from flask import Flask, request, jsonify, send_file, abort
import hmac
import io
import json
import os
from sqlalchemy.exc import IntegrityError

from database.config import database_url
from database.extensions import db
from database.models import User, Club, Team, SportProfile, club_membership  # Importer les modèles pour qu'ils soient enregistrés
from dotenv import load_dotenv
from werkzeug.security import generate_password_hash, check_password_hash
import random
import pyotp
from flask_mail import Mail, Message
import secrets
from datetime import datetime, timedelta

# Couche service : la logique BigQuery et Strava est extraite de ce fichier.
from services.bigquery_service import (
    configure_credentials as configure_bigquery_credentials,
    get_last_etl_executions,
)
from services.sport_profile import ProfileError, validate as validate_sport_profile
from services import strava_sync
from services.strava_tokens import JetonIndisponible, jeton_valide as jeton_strava_valide
from services.strava_service import (
    disconnect_user as disconnect_strava_user,
    get_strava_payload,
    list_connected_users as list_connected_strava_users,
    update_user_tokens as update_strava_tokens,
)


load_dotenv()

basedir = os.path.abspath(os.path.dirname(__file__))
app = Flask(__name__)
API_SECRET_KEY = os.environ.get("API_TOKEN")
INTERNAL_API_TOKEN = os.getenv('INTERNAL_API_TOKEN')  # workers d'ingestion, routes /internal/ seulement

# Postgres si DATABASE_URL est défini, sinon SQLite local (voir database/config.py)
app.config['SQLALCHEMY_DATABASE_URI'] = database_url()
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False # Pour économiser de la mémoire
# Vérifie la connexion avant de la réutiliser : évite les erreurs après un redémarrage de Postgres
app.config['SQLALCHEMY_ENGINE_OPTIONS'] = {'pool_pre_ping': True}

# Configuration de Flask-Mail
app.config['MAIL_SERVER'] = 'smtp.gmail.com'
app.config['MAIL_PORT'] = 587
app.config['MAIL_USE_TLS'] = True
app.config['MAIL_USERNAME'] = os.getenv('MAIL_USERNAME')
app.config['MAIL_PASSWORD'] = os.getenv('MAIL_PASSWORD')
app.config['MAIL_DEFAULT_SENDER'] = os.getenv('MAIL_USERNAME')
app.config['FRONTEND_URL'] = os.getenv('APP_URL')

mail = Mail(app)

db.init_app(app)

# Configuration de l'authentification Google Cloud pour BigQuery.
# Le client BigQuery est instancié à la demande dans services/bigquery_service.py.
configure_bigquery_credentials(os.path.join(basedir, "gcp-key.json"))



# Le schéma de la base est géré par les migrations Alembic (dossier migrations/),
# appliquées au démarrage du conteneur par database/bootstrap.py.
# En local : cd api && python -m database.bootstrap


@app.before_request  # Vérification du jeton Bearer avant chaque requête
def check_api_key():
    """Deux jetons, deux périmètres :

    - ``API_TOKEN`` (frontend) : toutes les routes sauf ``/internal/`` ;
    - ``INTERNAL_API_TOKEN`` (workers d'ingestion) : uniquement ``/internal/``, qui
      délivre des jetons Strava. Sans cette variable, les routes internes sont fermées.

    Comparaison à temps constant : ``==`` s'arrête au premier caractère différent,
    ce qui permettrait en théorie de deviner le jeton en mesurant les temps de réponse.
    """
    internal = request.path.startswith('/internal/')
    expected = INTERNAL_API_TOKEN if internal else API_SECRET_KEY
    auth_header = request.headers.get('Authorization', '')
    if expected and auth_header.startswith('Bearer '):
        token = auth_header[len('Bearer '):]
        if hmac.compare_digest(token.encode(), expected.encode()):
            return  # jeton valide pour ce périmètre
    abort(401, description="Accès refusé : Token Bearer invalide ou manquant")


@app.route('/users', methods=['GET', 'POST'])
def get_users():
    if request.method == 'POST':
        data = request.get_json(silent=True) or {}
        if not all(data.get(k) for k in ('username', 'email', 'password')):
            return {'error': "username, email et password sont obligatoires"}, 400
        if User.query.filter((User.username == data['username']) | (User.email == data['email'])).first():
            return {'error': "Nom d'utilisateur ou e-mail déjà utilisé"}, 409
        photo=data.get('photo')
        if not photo:
            avatar_dir = os.path.join(basedir, 'static', 'avatars')
            if os.path.exists(avatar_dir):
                avatars = os.listdir(avatar_dir)
                if avatars:
                    photo = os.path.join('avatars', random.choice(avatars))
            if photo:
                with open(os.path.join(basedir, 'static', photo), 'rb') as f:
                    photo = f.read()

        new_user = User(
            username=data['username'],
            password_hash=generate_password_hash(data['password']),
            photo=photo,
            email=data['email']
        )
        db.session.add(new_user)
        try:
            db.session.commit()
        except IntegrityError:
            # Deux inscriptions simultanées avec le même nom : la contrainte d'unicité tranche
            db.session.rollback()
            return {'error': "Nom d'utilisateur ou e-mail déjà utilisé"}, 409
        return {'message': 'User created successfully'}, 201
    
    users = User.query.all()
    return {'users': [user.username for user in users]}

@app.route('/users/<username>', methods=['GET', 'PUT', 'DELETE'])
def get_user(username):
    user = User.query.filter_by(username=username).first()
    if not user:
        return {'error': 'User not found'}, 404
    if request.method == 'DELETE':
        db.session.delete(user)
        db.session.commit()
        return {'message': 'User deleted successfully'}, 200
    if request.method == 'PUT':
        data = request.get_json()
        user.first_name = data.get('first_name', user.first_name)
        user.last_name = data.get('last_name', user.last_name)
        user.email = data.get('email', user.email)
        try :
            db.session.commit()
        except Exception as e:
            db.session.rollback()
            return {'error': 'Email already in use'}, 400
        return {'message': 'User updated successfully'}, 200
    return {
        'id': user.id,
        'username': user.username,
        'first_name': user.first_name,
        'last_name': user.last_name,
        'email': user.email,
        'is_strava_connected': user.is_strava_connected,
        'is_2fa_enabled': user.is_2fa_enabled,
        'is_admin': user.is_admin,
        'sport_profile': _sport_profile_dict(user),
        'clubs': [{
        'id': c.id, 'name': c.name, 'admin': c.admin.username, 'members_count': c.members.count(), 'teams_count': len(c.teams), 'code': c.code, "is_private": c.is_private
        } for c in user.clubs]
    }

def _sport_profile_dict(user):
    """Profil sportif enregistré (avec sa date de mise à jour) ou None s'il n'a jamais été saisi."""
    if not user.sport_profile:
        return None
    data = json.loads(user.sport_profile.data)
    data['updatedAt'] = user.sport_profile.updated_at.date().isoformat()
    return data


@app.route('/users/<username>/sport-profile', methods=['GET', 'PUT'])
def sport_profile(username):
    user = User.query.filter_by(username=username).first()
    if not user:
        return {'error': 'User not found'}, 404
    if request.method == 'PUT':
        try:
            data = validate_sport_profile(request.get_json(silent=True))
        except ProfileError as e:
            return {'error': str(e)}, 400
        if user.sport_profile:
            user.sport_profile.data = json.dumps(data)
        else:
            user.sport_profile = SportProfile(data=json.dumps(data))
        db.session.commit()
    profile = _sport_profile_dict(user)
    if profile is None:
        return {'error': 'Sport profile not set'}, 404
    return profile, 200


@app.route('/users/<username>/photo', methods=['GET'])
def get_user_photo(username):
    user = User.query.filter_by(username=username).first()
    
    if not user or not user.photo:
        return jsonify({'error': 'Photo not found'}), 404

    # Convertir le binaire en fichier lisible par Flask
    return send_file(
        io.BytesIO(user.photo),
        mimetype='image/png', # Ou image/jpeg selon ce que vous stockez
        as_attachment=False,
        download_name=f'{username}.png'
    )
    
@app.route('/users/<username>/photo', methods=['POST'])
def upload_user_photo(username):
    user = User.query.filter_by(username=username).first()
    if not user:
        return {'error': 'User not found'}, 404
    
    if 'photo' not in request.files:
        return {'error': 'No file part'}, 400
        
    file = request.files['photo']
    
    if file.filename == '':
        return {'error': 'No selected file'}, 400

    # On lit le fichier binaire et on l'enregistre
    user.photo = file.read()
    db.session.commit()
    
    return {'message': 'Photo updated successfully'}, 200

@app.route('/users/<username>/password', methods=['PUT'])
def update_user_password(username):
    user = User.query.filter_by(username=username).first()
    
    if not user:
        return jsonify({'error': 'User not found'}), 404

    data = request.get_json()
    new_password = data.get('new_password')
    if not new_password:
        return jsonify({'error': 'New password is required'}), 400

    user.password_hash = generate_password_hash(new_password)
    db.session.commit()
    return {'message': 'Password updated successfully'}, 200

@app.after_request
def _marquer_routes_obsoletes(response):
    if request.path == '/etl/stravausers':
        # Obsolète (ADR 0007) : renvoie les jetons de tous les utilisateurs en un seul appel.
        # Gardée pour l'ancien script pipeline/ingestion/main.py, supprimée à l'étape M3.
        response.headers['Deprecation'] = 'true'
        response.headers['Link'] = '</internal/strava/athletes/{id}/token>; rel="successor-version"'
    return response


@app.route('/etl/stravausers', methods=['GET', 'PUT'])
def list_strava_users():
    app.logger.warning("Route obsolète /etl/stravausers appelée (%s) : utiliser /internal/strava/athletes/<id>/token", request.method)
    if request.method == 'PUT':
        data = request.get_json()
        username = data.get('username')
        user = User.query.filter_by(username=username).first()
        if not user:
            return jsonify({'error': 'User not found'}), 404
        # L'ETL pilote lui-même le flag is_strava_connected (mark_connected=False).
        update_strava_tokens(user, data, mark_connected=False)
        return {'message': 'Strava data updated successfully'}, 200

    return jsonify(list_connected_strava_users())


@app.route('/internal/strava/athletes/<int:athlete_id>/token', methods=['POST'])
def internal_strava_token(athlete_id):
    """Jeton d'accès valide pour un athlète (workers d'ingestion, jeton INTERNAL_API_TOKEN)."""
    try:
        body, status = jeton_strava_valide(athlete_id), 200
    except JetonIndisponible as e:
        body, status = {'error': e.message}, e.status
    response = jsonify(body)
    response.status_code = status
    response.headers['Cache-Control'] = 'no-store'  # un jeton ne doit jamais être mis en cache
    return response


@app.route('/internal/strava/sync/reserver', methods=['POST'])
def internal_strava_sync_reserver():
    """Un worker réserve un import d'historique à faire avancer (204 s'il n'y a rien)."""
    data = request.get_json(silent=True) or {}
    try:
        tache = strava_sync.reserver(data.get('worker', ''), data.get('duree_s', 300), data.get('phases'))
    except strava_sync.SyncErreur as e:
        return {'error': e.message}, e.status
    if tache is None:
        return '', 204
    return tache, 200


@app.route('/internal/strava/sync/<int:athlete_id>', methods=['PUT'])
def internal_strava_sync_avancer(athlete_id):
    """Le worker qui détient la réservation enregistre sa progression (curseurs, compteurs, statut)."""
    data = request.get_json(silent=True) or {}
    try:
        return strava_sync.avancer(athlete_id, data.get('worker', ''), data), 200
    except strava_sync.SyncErreur as e:
        return {'error': e.message}, e.status


@app.route('/users/<username>/strava', methods=['GET', 'PUT', 'DELETE'])
def update_user_strava(username):
    user = User.query.filter_by(username=username).first()
    if not user:
        return jsonify({'error': 'User not found'}), 404
    if request.method == 'GET':
        return get_strava_payload(user)
    if request.method == 'DELETE':
        disconnect_strava_user(user)
        return {'message': 'Strava disconnected successfully'}, 200
    if request.method == 'PUT':
        update_strava_tokens(user, request.get_json(), mark_connected=True)
        return {'message': 'Strava connection updated successfully'}, 200

@app.route('/auth', methods=['POST'])
def authenticate():
    data = request.get_json()
    user = User.query.filter_by(username=data['username']).first()
    if user and check_password_hash(user.password_hash, data['password']):
        return {'message': 'Authentication successful'}, 200
    return {'message': 'Invalid credentials'}, 401

@app.route('/auth/request-reset', methods=['POST'])
def request_reset_password():
    data = request.get_json()
    email = data.get('email')
    user = User.query.filter_by(email=email).first()
    
    if user:
        # Générer un token sécurisé
        token = secrets.token_urlsafe(32)
        user.reset_token = token
        # Le lien expire dans 1 heure
        user.reset_token_expiration = datetime.utcnow() + timedelta(hours=1)
        db.session.commit()
        
        # Envoyer l'email
        reset_link = f"{app.config['FRONTEND_URL']}/reset-password/{token}"
        msg = Message("Réinitialisation de votre mot de passe Altarun",
                      recipients=[email], )
        msg.body = f"Bonjour {user.username},\n\nPour réinitialiser votre mot de passe, cliquez sur le lien suivant :\n{reset_link}\n\nCe lien expire dans 1 heure.\n\nSi vous n'avez pas demandé ceci, ignorez cet e-mail."
        
        try:
            mail.send(msg)
            print(f"Sent password reset email to {email}")
        except Exception as e:
            print(f"Failed to send email: {e}")
            return {'error': str(e)}, 500

    # On retourne toujours un succès pour ne pas révéler si l'email existe ou non (sécurité)
    return {'message': 'Si cet email existe, un lien a été envoyé.'}, 200

@app.route('/auth/reset-password', methods=['POST'])
def reset_password():
    data = request.get_json()
    token = data.get('token')
    new_password = data.get('new_password')
    
    user = User.query.filter_by(reset_token=token).first()
    
    if not user or user.reset_token_expiration < datetime.utcnow():
        return {'error': 'Jeton invalide ou expiré'}, 400
        
    # Mise à jour du mot de passe
    user.password_hash = generate_password_hash(new_password)
    user.reset_token = None
    user.reset_token_expiration = None
    db.session.commit()
    
    return {'message': 'Mot de passe mis à jour avec succès'}, 200

@app.route('/users/<username>/2fa/status', methods=['GET'])
def check_2fa(username):
    user = User.query.filter_by(username=username).first()
    if user:
        return {'is_2fa_enabled': user.is_2fa_enabled}, 200
    return {'error': 'User not found'}, 404

@app.route('/users/<username>/2fa/enable', methods=['POST'])
def activate_2fa(username):
    secret = pyotp.random_base32()
    user = User.query.filter_by(username=username).first()
    if user:
        user.is_2fa_enabled = True
        user.two_fa_secret = secret
        db.session.commit()
        return {'message': '2FA activated', 'secret': secret}, 200
    return {'error': 'User not found'}, 404

@app.route('/users/<username>/2fa/disable', methods=['POST'])
def deactivate_2fa(username):
    user = User.query.filter_by(username=username).first()
    if user:
        user.is_2fa_enabled = False
        user.two_fa_secret = None
        db.session.commit()
        return {'message': '2FA deactivated'}, 200
    return {'error': 'User not found'}, 404

@app.route('/users/<username>/2fa/verify', methods=['POST'])
def check_2fa_code(username):
    code = request.json.get('token')
    user = User.query.filter_by(username=username).first()
    if user and user.is_2fa_enabled:
        totp = pyotp.TOTP(user.two_fa_secret)
        if totp.verify(code):
            return {'valid': True}, 200
        else:
            return {'valid': False}, 200
    return {'error': 'User not found or 2FA not enabled'}, 404

@app.route('/check_email', methods=['GET'])
def check_email():
    email = request.args.get('email')
    user = User.query.filter_by(email=email).first()
    if user:
        return {'available': False}, 200
    return {'available': True}, 200

# --- ROUTES CLUBS ---

@app.route('/clubs/auth', methods=['POST'])
def club_authenticate():
    data = request.get_json()
    club = Club.query.filter_by(id=data['id']).first()
    if club.is_private==False or (club.is_private==True and check_password_hash(club.password_hash, data['password'])):
        return {'message': 'Authentication successful'}, 200
    return {'message': 'Invalid credentials'}, 401

@app.route('/clubs', methods=['GET', 'POST'])
def handle_clubs():
    if request.method == 'POST':
        data = request.get_json()
        user_id = data.get('user_id')
        
        user = User.query.get(user_id)
        if not user: return {'error': 'User not found'}, 404
        
        code=random.choices('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', k=6) # Génération d'un code unique 
        while Club.query.filter_by(code=''.join(code)).first() is not None: # Vérification de l'unicité
            code=random.choices('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', k=6)
        
        new_club = Club(name=data['name'], admin_id=user_id, code=''.join(code))
        # L'admin rejoint automatiquement son club
        new_club.members.append(user)
        
        db.session.add(new_club)
        db.session.commit()
        return {'message': f'Club {new_club.name} créé'}, 201

    # GET : Récupérer tous les clubs
    clubs = Club.query.all()
    return jsonify([{
        'id': c.id, 'name': c.name, 'admin': c.admin.username, 'members_count': c.members.count(), 'teams_count': len(c.teams), 'code': c.code, 'is_private': c.is_private
    } for c in clubs])

@app.route('/clubs/<int:club_id>', methods=['GET'])
def get_club(club_id):
    club = Club.query.get_or_404(club_id)
    return {
        'id': club.id,
        'name': club.name,
        'admin': club.admin.username,
        'members_count': club.members.count(),
        'teams_count': len(club.teams),
        'code': club.code,
        'is_private': club.is_private
    }
    
    
# --- ROUTE JOIN (Rejoindre un club) ---

@app.route('/clubs/<int:club_id>/join', methods=['POST'])
def join_club(club_id):
    data = request.get_json()
    user_id = data.get('user_id') # Qui veut rejoindre ?
    
    club = Club.query.get_or_404(club_id)
    user = User.query.get(user_id)
    
    if not user: return {'error': 'User not found'}, 404
    if club in user.clubs: return {'error': 'Déjà membre'}, 400

    user.clubs.append(club)
    db.session.commit()
    return {'message': f'{user.username} a rejoint {club.name}'}, 200

# --- ROUTES TEAMS ---

@app.route('/clubs/<int:club_id>/teams', methods=['GET', 'POST'])
def handle_teams(club_id):
    club = Club.query.get_or_404(club_id)

    if request.method == 'POST':
        data = request.get_json()
        # Seul l'admin du club (vérifié via user_id du JSON) peut créer
        if club.admin_id != data.get('user_id'):
            return {'error': 'Action réservée à l\'admin'}, 403
        
        new_team = Team(name=data['name'], club_id=club_id)
        db.session.add(new_team)
        db.session.commit()
        return {'message': 'Team créée'}, 201

    # GET : Récupérer les teams du club
    return jsonify([{'id': t.id, 'name': t.name} for t in club.teams])

# --- ROUTE MEMBRES DU CLUB AVEC LEUR TEAM ---

@app.route('/clubs/<int:club_id>/members', methods=['GET'])
def get_club_members(club_id):
    club = Club.query.get_or_404(club_id)
    results = []

    for member in club.members:
        # On cherche la team du membre dans CE club précis
        user_team = next((t.name for t in member.teams if t.club_id == club_id), "Aucune")
        results.append({
            'username': member.username,
            'team': user_team
        })
    return jsonify(results)

@app.route('/clubs/<int:club_id>/teams/<int:team_id>/add-member', methods=['POST'])
def add_member_to_team(club_id, team_id):
    data = request.get_json()
    user_id = data.get('user_id')
    admin_id = data.get('admin_id') # vérifier que c'est l'admin qui fait l'action

    # Récupération des objets ou erreur 404 si l'ID n'existe pas
    user = User.query.get_or_404(user_id)
    club = Club.query.get_or_404(club_id)
    team = Team.query.get_or_404(team_id)

    # 1. VERIFICATION : Est-ce que l'utilisateur est membre du club ?
    # On utilise "club.members" car c'est le backref défini dans ton modèle
    if user not in club.members:
        return {
            'error': 'Forbidden',
            'message': f'L utilisateur {user.username} doit d abord rejoindre le club {club.name} avant d integrer une equipe.'
        }, 403

    # 2. VERIFICATION : Est-ce qu'il est déjà dans une autre équipe de CE club ?
    already_in_a_team = any(t.club_id == club_id for t in user.teams)
    if already_in_a_team:
        return {
            'error': 'Conflict',
            'message': 'Cet utilisateur est deja affecte a une autre equipe dans ce club.'
        }, 409

    # 3. AJOUT A L'EQUIPE
    if user not in team.members:
        team.members.append(user)
        db.session.commit()
        return {'message': f'{user.username} a ete ajoute avec succes a l equipe {team.name}'}, 200
    
    return {'message': 'L utilisateur est deja dans cette equipe.'}, 200

@app.route('/admin/stats', methods=['GET'])
def get_admin_stats():
    # Statistiques de base
    total_users = User.query.count()
    total_clubs = Club.query.count()
    total_teams = Team.query.count()
    
    # Strava
    users_with_strava = User.query.filter_by(is_strava_connected=True).count()
    strava_percentage = (users_with_strava / total_users * 100) if total_users > 0 else 0
    
    # Moyennes
    # Nombre total d'adhésions (table de liaison club_membership)
    total_memberships = db.session.query(club_membership).count()
    avg_clubs_per_user = (total_memberships / total_users) if total_users > 0 else 0
    avg_users_per_club = (total_memberships / total_clubs) if total_clubs > 0 else 0
    
    # Evolution (Exemple : inscrits les 7 derniers jours)
    seven_days_ago = datetime.utcnow() - timedelta(days=7)
    new_users_week = User.query.filter(User.created_at >= seven_days_ago).count()
    
    return jsonify({
        'total_users': total_users,
        'total_clubs': total_clubs,
        'total_teams': total_teams,
        'users_with_strava': users_with_strava,
        'strava_percentage': round(strava_percentage, 1),
        'avg_clubs_per_user': round(avg_clubs_per_user, 2),
        'avg_users_per_club': round(avg_users_per_club, 2),
        'new_users_week': new_users_week
    }), 200

@app.route('/admin/users', methods=['GET'])
def get_all_users_admin():
    # Récupère tous les utilisateurs pour le tableau de bord admin
    users = User.query.all()
    return jsonify([{
        'id': u.id,
        'username': u.username,
        'email': u.email,
        'is_admin': u.is_admin,
        'created_at': u.created_at
    } for u in users])

@app.route('/admin/users/<int:user_id>/role', methods=['PUT'])
def update_user_role(user_id):
    data = request.get_json()
    user = User.query.get_or_404(user_id)
    
    # On met à jour le statut admin
    if 'is_admin' in data:
        user.is_admin = data['is_admin']
        db.session.commit()
        return {'message': f'Rôle mis à jour pour {user.username}'}, 200
    
    return {'error': 'Données manquantes'}, 400


@app.route('/bigquery-data/last-executions', methods=['GET'])
def get_bigquery_data():
    """Retourne les 10 dernières exécutions de l'ETL Strava depuis BigQuery.

    La logique BigQuery est dans services/bigquery_service.py. Ici, la route
    se contente d'appeler le service et de gérer la réponse HTTP.
    """
    try:
        results = get_last_etl_executions(limit=10)
        return jsonify(results), 200
    except Exception as e:
        print(f"Erreur BigQuery: {e}")
        return jsonify({'error': str(e)}), 500

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=False)