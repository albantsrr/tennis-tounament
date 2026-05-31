import sqlite3
import random
import os
from flask import Flask, g, jsonify, request, send_from_directory
from werkzeug.utils import secure_filename

app = Flask(__name__, static_folder='static', static_url_path='')

DATABASE = 'tennis.db'
UPLOAD_FOLDER = os.path.join(os.path.dirname(__file__), 'static', 'uploads')
ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'gif', 'webp'}
os.makedirs(UPLOAD_FOLDER, exist_ok=True)


def get_db():
    db = getattr(g, '_database', None)
    if db is None:
        db = g._database = sqlite3.connect(DATABASE)
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys = ON')
    return db


@app.teardown_appcontext
def close_connection(exception):
    db = getattr(g, '_database', None)
    if db is not None:
        db.close()


def init_db():
    with app.app_context():
        db = get_db()
        with open('schema.sql', 'r') as f:
            db.executescript(f.read())
        db.commit()


# --- Static ---

@app.route('/')
def index():
    return send_from_directory('static', 'index.html')


# --- Players ---

@app.route('/api/players', methods=['GET'])
def get_players():
    db = get_db()
    players = db.execute('SELECT * FROM players ORDER BY name').fetchall()
    return jsonify([dict(p) for p in players])


@app.route('/api/players', methods=['POST'])
def add_player():
    data = request.get_json()
    name = (data.get('name') or '').strip()
    stake = data.get('stake', 10)
    if not name:
        return jsonify({'error': 'Le nom est requis'}), 400
    try:
        db = get_db()
        db.execute('INSERT INTO players (name, stake) VALUES (?, ?)', (name, stake))
        db.commit()
        player = db.execute('SELECT * FROM players WHERE name = ?', (name,)).fetchone()
        return jsonify(dict(player)), 201
    except sqlite3.IntegrityError:
        return jsonify({'error': 'Ce joueur existe déjà'}), 409


@app.route('/api/players/<int:player_id>/photo', methods=['POST'])
def upload_photo(player_id):
    db = get_db()
    if not db.execute('SELECT 1 FROM players WHERE id = ?', (player_id,)).fetchone():
        return jsonify({'error': 'Joueur introuvable'}), 404
    if 'photo' not in request.files:
        return jsonify({'error': 'Pas de fichier envoyé'}), 400
    f = request.files['photo']
    ext = f.filename.rsplit('.', 1)[-1].lower() if '.' in f.filename else ''
    if ext not in ALLOWED_EXTENSIONS:
        return jsonify({'error': 'Format non supporté (jpg, png, gif, webp)'}), 400
    filename = secure_filename(f'player_{player_id}.{ext}')
    f.save(os.path.join(UPLOAD_FOLDER, filename))
    url = f'/uploads/{filename}'
    db.execute('UPDATE players SET photo = ? WHERE id = ?', (url, player_id))
    db.commit()
    return jsonify({'photo': url})


@app.route('/api/players/<int:player_id>', methods=['DELETE'])
def delete_player(player_id):
    db = get_db()
    has_scores = db.execute(
        '''SELECT 1 FROM scores s
           JOIN matchups m ON s.matchup_id = m.id
           WHERE m.player1_id = ? OR m.player2_id = ?''',
        (player_id, player_id)
    ).fetchone()
    if has_scores:
        return jsonify({'error': 'Impossible de supprimer un joueur qui a déjà joué'}), 400
    db.execute('DELETE FROM players WHERE id = ?', (player_id,))
    db.commit()
    return '', 204


# --- Draw ---

@app.route('/api/draw', methods=['POST'])
def create_draw():
    db = get_db()
    players = db.execute('SELECT id FROM players').fetchall()
    ids = [p['id'] for p in players]
    if len(ids) < 2:
        return jsonify({'error': 'Il faut au moins 2 joueurs pour tirer au sort'}), 400

    random.shuffle(ids)
    pairs = [(ids[i], ids[i + 1]) for i in range(0, len(ids) - 1, 2)]
    bye = ids[-1] if len(ids) % 2 != 0 else None

    db.execute('INSERT INTO draws DEFAULT VALUES')
    draw_id = db.execute('SELECT last_insert_rowid()').fetchone()[0]
    for p1, p2 in pairs:
        db.execute(
            'INSERT INTO matchups (draw_id, player1_id, player2_id) VALUES (?, ?, ?)',
            (draw_id, p1, p2)
        )
    db.commit()

    matchups = _get_matchups_for_draw(db, draw_id)
    return jsonify({'draw_id': draw_id, 'bye': bye, 'matchups': matchups}), 201


# --- Matchups ---

@app.route('/api/matchups', methods=['GET'])
def get_matchups():
    db = get_db()
    latest_draw = db.execute('SELECT id FROM draws ORDER BY id DESC LIMIT 1').fetchone()
    if not latest_draw:
        return jsonify([])
    matchups = _get_matchups_for_draw(db, latest_draw['id'])
    return jsonify(matchups)


def _get_matchups_for_draw(db, draw_id):
    rows = db.execute(
        '''SELECT m.id, m.status,
                  p1.id AS p1_id, p1.name AS p1_name, p1.photo AS p1_photo,
                  p2.id AS p2_id, p2.name AS p2_name, p2.photo AS p2_photo,
                  s.winner_id, s.score_p1, s.score_p2,
                  w.name AS winner_name
           FROM matchups m
           JOIN players p1 ON m.player1_id = p1.id
           JOIN players p2 ON m.player2_id = p2.id
           LEFT JOIN scores s ON s.matchup_id = m.id
           LEFT JOIN players w ON s.winner_id = w.id
           WHERE m.draw_id = ?
           ORDER BY m.id''',
        (draw_id,)
    ).fetchall()
    return [dict(r) for r in rows]


# --- Scores ---

@app.route('/api/scores', methods=['GET'])
def get_scores():
    db = get_db()
    rows = db.execute(
        '''SELECT s.id, s.score_p1, s.score_p2, s.played_at,
                  m.player1_id AS p1_id, m.player2_id AS p2_id,
                  p1.name AS p1_name, p1.photo AS p1_photo,
                  p2.name AS p2_name, p2.photo AS p2_photo,
                  s.winner_id, w.name AS winner_name
           FROM scores s
           JOIN matchups m ON s.matchup_id = m.id
           JOIN players p1 ON m.player1_id = p1.id
           JOIN players p2 ON m.player2_id = p2.id
           JOIN players w ON s.winner_id = w.id
           ORDER BY s.played_at DESC'''
    ).fetchall()
    return jsonify([dict(r) for r in rows])


@app.route('/api/scores', methods=['POST'])
def add_score():
    data = request.get_json()
    matchup_id = data.get('matchup_id')
    winner_id = data.get('winner_id')
    score_p1 = data.get('score_p1', '')
    score_p2 = data.get('score_p2', '')
    if not matchup_id or not winner_id:
        return jsonify({'error': 'matchup_id et winner_id sont requis'}), 400
    db = get_db()
    matchup = db.execute('SELECT * FROM matchups WHERE id = ?', (matchup_id,)).fetchone()
    if not matchup:
        return jsonify({'error': 'Matchup introuvable'}), 404
    if winner_id not in (matchup['player1_id'], matchup['player2_id']):
        return jsonify({'error': 'Le gagnant doit être l\'un des deux joueurs du match'}), 400
    try:
        db.execute(
            'INSERT INTO scores (matchup_id, winner_id, score_p1, score_p2) VALUES (?, ?, ?, ?)',
            (matchup_id, winner_id, score_p1, score_p2)
        )
        db.execute('UPDATE matchups SET status = ? WHERE id = ?', ('played', matchup_id))
        db.commit()
        return jsonify({'ok': True}), 201
    except sqlite3.IntegrityError:
        return jsonify({'error': 'Ce match a déjà un score'}), 409


@app.route('/api/scores/<int:score_id>', methods=['PUT'])
def update_score(score_id):
    data = request.get_json()
    winner_id = data.get('winner_id')
    score_p1 = data.get('score_p1', '')
    score_p2 = data.get('score_p2', '')
    if not winner_id:
        return jsonify({'error': 'winner_id est requis'}), 400
    db = get_db()
    row = db.execute(
        'SELECT s.id, m.player1_id, m.player2_id FROM scores s JOIN matchups m ON s.matchup_id = m.id WHERE s.id = ?',
        (score_id,)
    ).fetchone()
    if not row:
        return jsonify({'error': 'Score introuvable'}), 404
    if winner_id not in (row['player1_id'], row['player2_id']):
        return jsonify({'error': 'Le gagnant doit être l\'un des deux joueurs du match'}), 400
    db.execute(
        'UPDATE scores SET winner_id = ?, score_p1 = ?, score_p2 = ? WHERE id = ?',
        (winner_id, score_p1, score_p2, score_id)
    )
    db.commit()
    return jsonify({'ok': True})


# --- Standings ---

@app.route('/api/standings', methods=['GET'])
def get_standings():
    db = get_db()
    rows = db.execute(
        '''SELECT p.id, p.name, p.stake,
                  COUNT(s.id) AS games_played,
                  SUM(CASE WHEN s.winner_id = p.id THEN 1 ELSE 0 END) AS wins,
                  SUM(CASE WHEN s.winner_id IS NOT NULL AND s.winner_id != p.id THEN 1 ELSE 0 END) AS losses
           FROM players p
           LEFT JOIN matchups m ON (m.player1_id = p.id OR m.player2_id = p.id)
           LEFT JOIN scores s ON s.matchup_id = m.id
           GROUP BY p.id
           ORDER BY wins DESC, losses ASC, p.name ASC'''
    ).fetchall()
    return jsonify([dict(r) for r in rows])


if __name__ == '__main__':
    init_db()
    app.run(debug=True)
