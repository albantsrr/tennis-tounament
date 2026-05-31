// --- Helpers ---

async function fetchJSON(url, options = {}) {
  const res = await fetch(url, {
    headers: options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' },
    ...options,
  });
  if (res.status === 204) return null;
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Erreur inconnue');
  return data;
}

function toast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'show' + (isError ? ' error' : '');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => { el.className = ''; }, 3000);
}

function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function avatar(player, size = 36) {
  if (player.photo) {
    return `<img class="player-avatar" src="${escapeHtml(player.photo)}?t=${Date.now()}" alt="${escapeHtml(player.name)}" style="width:${size}px;height:${size}px">`;
  }
  return `<span class="avatar-placeholder" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px">${escapeHtml(player.name[0].toUpperCase())}</span>`;
}

// --- Tab routing ---

const tabs = { players, draw, matchups, scores, standings };

function navigate(tab) {
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  tabs[tab]();
}

document.addEventListener('DOMContentLoaded', () => {
  document.body.insertAdjacentHTML('beforeend', '<div id="toast"></div><div id="draw-overlay"><div class="draw-stage"><h3>Tirage en cours...</h3><span class="draw-ball">🎾</span><div class="draw-names" id="draw-names"></div><div class="draw-pair-reveal" id="draw-pairs"></div></div></div>');

  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => navigate(btn.dataset.tab));
  });

  navigate('players');
});

// --- Players tab ---

async function players() {
  const content = document.getElementById('content');
  content.innerHTML = '<div class="card"><p class="empty-state">Chargement...</p></div>';
  try {
    const list = await fetchJSON('/api/players');

    const rows = list.length
      ? list.map(p => `<tr data-player-id="${p.id}">
          <td style="display:flex;align-items:center;gap:0.5rem">
            ${avatar(p)}
            <span>${escapeHtml(p.name)}</span>
            <label class="upload-label" title="Changer la photo">
              📷
              <input type="file" accept="image/*" class="photo-input" data-id="${p.id}">
            </label>
          </td>
          <td>${escapeHtml(String(p.stake))} €</td>
          <td><button class="btn btn-danger del-btn" data-id="${p.id}">Virer</button></td>
        </tr>`).join('')
      : '<tr><td colspan="3" class="empty-state">Pas encore de joueurs.</td></tr>';

    const pot = list.reduce((sum, p) => sum + p.stake, 0);

    content.innerHTML = `
      <div class="card">
        <h2>Joueurs inscrits</h2>
        <table>
          <thead><tr><th>Joueur</th><th>Mise</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        ${list.length ? `<p class="pot-total">Pot commun : ${pot} €</p>` : ''}
        <div class="form-row">
          <input type="text" id="p-name" placeholder="Nom du joueur" maxlength="50">
          <input type="number" id="p-stake" value="10" min="1" style="max-width:90px">
          <span style="align-self:center;color:#666;font-size:0.9rem">€</span>
          <button class="btn btn-primary" id="add-player-btn">Ajouter</button>
        </div>
      </div>`;

    document.getElementById('add-player-btn').addEventListener('click', addPlayer);
    document.getElementById('p-name').addEventListener('keydown', e => { if (e.key === 'Enter') addPlayer(); });

    content.querySelectorAll('.del-btn').forEach(btn => {
      btn.addEventListener('click', () => deletePlayer(Number(btn.dataset.id)));
    });

    content.querySelectorAll('.photo-input').forEach(input => {
      input.addEventListener('change', () => uploadPhoto(Number(input.dataset.id), input));
    });
  } catch (e) {
    content.innerHTML = `<div class="card"><p class="empty-state">${escapeHtml(e.message)}</p></div>`;
  }
}

async function addPlayer() {
  const name = document.getElementById('p-name').value.trim();
  const stake = Number(document.getElementById('p-stake').value) || 10;
  if (!name) { toast('Faut quand même donner un nom !', true); return; }
  try {
    await fetchJSON('/api/players', { method: 'POST', body: JSON.stringify({ name, stake }) });
    toast(`${name} est dans la place !`);
    players();
  } catch (e) {
    toast(e.message, true);
  }
}

async function deletePlayer(id) {
  if (!confirm('Vraiment virer ce joueur ?')) return;
  try {
    await fetchJSON(`/api/players/${id}`, { method: 'DELETE' });
    toast('Joueur éliminé... du tournoi en tout cas.');
    players();
  } catch (e) {
    toast(e.message, true);
  }
}

async function uploadPhoto(id, input) {
  if (!input.files[0]) return;
  const fd = new FormData();
  fd.append('photo', input.files[0]);
  try {
    const res = await fetchJSON(`/api/players/${id}/photo`, { method: 'POST', body: fd });
    // Update avatar in-place without full reload
    const row = document.querySelector(`tr[data-player-id="${id}"]`);
    if (row) {
      const cell = row.querySelector('td');
      const oldAvatar = cell.querySelector('.player-avatar, .avatar-placeholder');
      const tmpImg = document.createElement('img');
      tmpImg.className = 'player-avatar';
      tmpImg.src = res.photo + '?t=' + Date.now();
      tmpImg.alt = '';
      tmpImg.style.width = tmpImg.style.height = '36px';
      if (oldAvatar) cell.replaceChild(tmpImg, oldAvatar);
    }
    toast('Photo mise à jour !');
  } catch (e) {
    toast(e.message, true);
  }
}

// --- Draw tab ---

async function draw() {
  const content = document.getElementById('content');
  try {
    const matchupList = await fetchJSON('/api/matchups');
    const hasExisting = matchupList.length > 0;

    content.innerHTML = `
      <div class="card">
        <h2>Tirage au sort</h2>
        <div class="draw-zone">
          <p style="margin-bottom:1.5rem;color:#555">
            ${hasExisting
              ? 'Un tirage existe déjà. Tu peux en refaire un — ça écrasera l\'ancien.'
              : 'Prêt à savoir qui va ridiculiser qui ?'}
          </p>
          <button class="btn-draw" id="draw-btn">🎾 Tirer au sort !</button>
        </div>
        <div id="draw-result"></div>
      </div>`;

    document.getElementById('draw-btn').addEventListener('click', async () => {
      if (hasExisting && !confirm('Refaire le tirage ? Le précédent sera perdu (les scores déjà entrés restent).')) return;
      const btn = document.getElementById('draw-btn');
      btn.disabled = true;

      try {
        const [playerList] = await Promise.all([fetchJSON('/api/players')]);
        await animateDraw(playerList);
        const result = await fetchJSON('/api/draw', { method: 'POST' });
        await revealPairs(result.matchups, playerList);

        const resultEl = document.getElementById('draw-result');
        if (resultEl) {
          const pairs = result.matchups.map(m => `<li><strong>${escapeHtml(m.p1_name)}</strong> vs <strong>${escapeHtml(m.p2_name)}</strong></li>`).join('');
          const bye = result.bye ? `<p style="margin-top:1rem;color:#888;font-size:0.9rem">⚡ Bye : un joueur passe automatiquement (nombre impair)</p>` : '';
          resultEl.innerHTML = `<ul style="list-style:none;margin-top:1rem;line-height:2">${pairs}</ul>${bye}`;
        }
        toast('Les dés sont jetés !');
      } catch (e) {
        toast(e.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  } catch (e) {
    content.innerHTML = `<div class="card"><p class="empty-state">${escapeHtml(e.message)}</p></div>`;
  }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function animateDraw(playerList) {
  const overlay = document.getElementById('draw-overlay');
  const namesEl = document.getElementById('draw-names');
  const pairsEl = document.getElementById('draw-pairs');
  pairsEl.innerHTML = '';
  namesEl.textContent = '';
  overlay.classList.add('visible');

  const names = playerList.map(p => p.name);
  // Slot-machine effect: cycle through names rapidly then slow down
  const totalFrames = 28;
  for (let i = 0; i < totalFrames; i++) {
    const delay = i < 18 ? 80 : 80 + (i - 18) * 40;
    namesEl.textContent = names[Math.floor(Math.random() * names.length)];
    await sleep(delay);
  }
  namesEl.textContent = '...';
  await sleep(400);
}

async function revealPairs(matchups, playerList) {
  const namesEl = document.getElementById('draw-names');
  const pairsEl = document.getElementById('draw-pairs');
  namesEl.textContent = `${matchups.length} match${matchups.length > 1 ? 's' : ''} !`;

  for (const m of matchups) {
    await sleep(600);
    const item = document.createElement('div');
    item.className = 'draw-pair-item';
    item.textContent = `${m.p1_name} ⚔️ ${m.p2_name}`;
    pairsEl.appendChild(item);
    await sleep(30);
    item.classList.add('show');
  }

  await sleep(1200);
  document.getElementById('draw-overlay').classList.remove('visible');
}

// --- Matchups tab ---

async function matchups() {
  const content = document.getElementById('content');
  try {
    const list = await fetchJSON('/api/matchups');
    if (!list.length) {
      content.innerHTML = '<div class="card"><p class="empty-state">Pas de matchups pour l\'instant. Lance un tirage !</p></div>';
      return;
    }

    const cards = list.map(m => {
      const statusBadge = m.status === 'played'
        ? '<span class="badge badge-played">Joué</span>'
        : '<span class="badge badge-pending">À jouer</span>';
      const scoreInfo = m.status === 'played'
        ? `<p class="score-display">Vainqueur : <strong>${escapeHtml(m.winner_name)}</strong> · ${escapeHtml(m.score_p1 || '')} / ${escapeHtml(m.score_p2 || '')}</p>`
        : '';
      const p1 = { name: m.p1_name, photo: m.p1_photo };
      const p2 = { name: m.p2_name, photo: m.p2_photo };
      return `<div class="matchup-card ${m.status === 'played' ? 'played' : ''}">
        <div class="matchup-player">${avatar(p1, 52)}<span>${escapeHtml(m.p1_name)}</span></div>
        <div class="matchup-duel">⚔️</div>
        <div class="matchup-player">${avatar(p2, 52)}<span>${escapeHtml(m.p2_name)}</span></div>
        <div style="margin-top:0.6rem">${statusBadge}</div>
        ${scoreInfo}
      </div>`;
    }).join('');

    content.innerHTML = `<div class="matchup-grid">${cards}</div>`;
  } catch (e) {
    content.innerHTML = `<div class="card"><p class="empty-state">${escapeHtml(e.message)}</p></div>`;
  }
}

// --- Scores tab ---

async function scores() {
  const content = document.getElementById('content');
  try {
    const [matchupList, scoreList] = await Promise.all([
      fetchJSON('/api/matchups'),
      fetchJSON('/api/scores'),
    ]);

    const pending = matchupList.filter(m => m.status === 'pending');

    let entrySection = '';
    if (pending.length) {
      const options = pending.map(m => `<option value="${m.id}">${escapeHtml(m.p1_name)} vs ${escapeHtml(m.p2_name)}</option>`).join('');
      entrySection = `
        <div class="card score-form">
          <h2>Saisir un résultat</h2>
          <div class="form-row">
            <select id="sc-matchup">${options}</select>
          </div>
          <div class="form-row" id="winner-row"></div>
          <div class="form-row">
            <input type="text" id="sc-score1" placeholder="Score J1 (ex: 6-4 7-5)">
            <input type="text" id="sc-score2" placeholder="Score J2">
            <button class="btn btn-primary" id="sc-submit">Valider</button>
          </div>
        </div>`;
    }

    const historyRows = scoreList.length
      ? scoreList.map(s => `
        <tr data-score-id="${s.id}" data-p1-id="${s.p1_id}" data-p2-id="${s.p2_id}" data-p1-name="${escapeHtml(s.p1_name)}" data-p2-name="${escapeHtml(s.p2_name)}">
          <td style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap">${avatar({name:s.p1_name,photo:s.p1_photo})}${escapeHtml(s.p1_name)} <span style="color:#aaa">vs</span> ${avatar({name:s.p2_name,photo:s.p2_photo})}${escapeHtml(s.p2_name)}</td>
          <td><strong>${escapeHtml(s.winner_name)}</strong></td>
          <td>${escapeHtml(s.score_p1 || '—')} / ${escapeHtml(s.score_p2 || '—')}</td>
          <td style="font-size:0.8rem;color:#888">${escapeHtml((s.played_at || '').slice(0, 10))}</td>
          <td><button class="btn btn-secondary edit-score-btn" style="font-size:0.8rem;padding:0.25rem 0.6rem" data-score-id="${s.id}" data-winner-id="${s.winner_id}" data-score-p1="${escapeHtml(s.score_p1 || '')}" data-score-p2="${escapeHtml(s.score_p2 || '')}">✏️ Modifier</button></td>
        </tr>`).join('')
      : '<tr><td colspan="5" class="empty-state">Aucun score encore. Les matchs se jouent, ou pas.</td></tr>';

    content.innerHTML = entrySection + `
      <div class="card">
        <h2>Historique des scores</h2>
        <table>
          <thead><tr><th>Match</th><th>Vainqueur</th><th>Score</th><th>Date</th><th></th></tr></thead>
          <tbody>${historyRows}</tbody>
        </table>
      </div>`;

    if (pending.length) {
      updateWinnerSelect(matchupList, pending);
      document.getElementById('sc-matchup').addEventListener('change', () => updateWinnerSelect(matchupList, pending));
      document.getElementById('sc-submit').addEventListener('click', () => submitScore(matchupList));
    }

    content.querySelectorAll('.edit-score-btn').forEach(btn => {
      btn.addEventListener('click', () => toggleEditScore(btn, scoreList));
    });
  } catch (e) {
    content.innerHTML = `<div class="card"><p class="empty-state">${escapeHtml(e.message)}</p></div>`;
  }
}

function updateWinnerSelect(matchupList, pending) {
  const sel = document.getElementById('sc-matchup');
  const matchup = pending.find(m => m.id === Number(sel.value));
  if (!matchup) return;
  const row = document.getElementById('winner-row');
  row.innerHTML = `<select id="sc-winner">
    <option value="${matchup.p1_id}">${escapeHtml(matchup.p1_name)}</option>
    <option value="${matchup.p2_id}">${escapeHtml(matchup.p2_name)}</option>
  </select>`;
}

async function submitScore(matchupList) {
  const matchup_id = Number(document.getElementById('sc-matchup').value);
  const winner_id = Number(document.getElementById('sc-winner').value);
  const score_p1 = document.getElementById('sc-score1').value.trim();
  const score_p2 = document.getElementById('sc-score2').value.trim();
  try {
    await fetchJSON('/api/scores', { method: 'POST', body: JSON.stringify({ matchup_id, winner_id, score_p1, score_p2 }) });
    toast('Score enregistré, le vaincu peut aller pleurer.');
    scores();
  } catch (e) {
    toast(e.message, true);
  }
}

function toggleEditScore(btn, scoreList) {
  const scoreId = Number(btn.dataset.scoreId);
  const row = btn.closest('tr');
  const existingEdit = row.nextElementSibling;

  // Close if already open
  if (existingEdit && existingEdit.classList.contains('score-edit-row')) {
    existingEdit.remove();
    btn.textContent = '✏️ Modifier';
    return;
  }

  btn.textContent = '✖ Annuler';
  const p1Id = Number(row.dataset.p1Id);
  const p2Id = Number(row.dataset.p2Id);
  const p1Name = row.dataset.p1Name;
  const p2Name = row.dataset.p2Name;
  const currentWinnerId = Number(btn.dataset.winnerId);

  const editRow = document.createElement('tr');
  editRow.className = 'score-edit-row';
  editRow.innerHTML = `<td colspan="5">
    <div style="display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center">
      <select id="edit-winner-${scoreId}">
        <option value="${p1Id}" ${currentWinnerId === p1Id ? 'selected' : ''}>${escapeHtml(p1Name)}</option>
        <option value="${p2Id}" ${currentWinnerId === p2Id ? 'selected' : ''}>${escapeHtml(p2Name)}</option>
      </select>
      <input type="text" id="edit-s1-${scoreId}" value="${escapeHtml(btn.dataset.scoreP1)}" placeholder="Score J1">
      <input type="text" id="edit-s2-${scoreId}" value="${escapeHtml(btn.dataset.scoreP2)}" placeholder="Score J2">
      <button class="btn btn-primary save-edit-btn" data-score-id="${scoreId}">Enregistrer</button>
    </div>
  </td>`;

  row.after(editRow);

  editRow.querySelector('.save-edit-btn').addEventListener('click', async () => {
    const winner_id = Number(document.getElementById(`edit-winner-${scoreId}`).value);
    const score_p1 = document.getElementById(`edit-s1-${scoreId}`).value.trim();
    const score_p2 = document.getElementById(`edit-s2-${scoreId}`).value.trim();
    try {
      await fetchJSON(`/api/scores/${scoreId}`, { method: 'PUT', body: JSON.stringify({ winner_id, score_p1, score_p2 }) });
      toast('Score corrigé !');
      scores();
    } catch (e) {
      toast(e.message, true);
    }
  });
}

// --- Standings tab ---

async function standings() {
  const content = document.getElementById('content');
  try {
    const list = await fetchJSON('/api/standings');
    if (!list.length) {
      content.innerHTML = '<div class="card"><p class="empty-state">Personne inscrit. C\'est un tournoi fantôme.</p></div>';
      return;
    }

    const medals = ['🥇', '🥈', '🥉'];
    const rows = list.map((p, i) => {
      const medal = medals[i] || '';
      return `<tr class="${i === 0 ? 'rank-1' : ''}">
        <td>${medal || String(i + 1)}</td>
        <td style="display:flex;align-items:center">${avatar(p)}${escapeHtml(p.name)}</td>
        <td>${p.games_played}</td>
        <td>${p.wins}</td>
        <td>${p.losses}</td>
        <td>${p.stake} €</td>
      </tr>`;
    }).join('');

    const pot = list.reduce((sum, p) => sum + p.stake, 0);

    content.innerHTML = `
      <div class="card">
        <h2>Classement</h2>
        <table>
          <thead><tr><th>#</th><th>Joueur</th><th>Matchs</th><th>Victoires</th><th>Défaites</th><th>Mise</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <p class="pot-total">Pot total : ${pot} € — que le meilleur gagne !</p>
      </div>`;
  } catch (e) {
    content.innerHTML = `<div class="card"><p class="empty-state">${escapeHtml(e.message)}</p></div>`;
  }
}
