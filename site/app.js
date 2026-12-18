'use strict';

const STORAGE_KEY = 'tresorerie-maquette-v1';
const TYPES = {
    engagement: {label: 'Engagement', sens: -1},
    mandat: {label: 'Mandat émis', sens: -1},
    titre: {label: 'Titre émis', sens: 1},
    'prev-depense': {label: 'Dépense prévue', sens: -1},
    'prev-recette': {label: 'Recette prévue', sens: 1},
};
const FREQUENCIES = {1: 'Mensuelle', 3: 'Trimestrielle', 12: 'Annuelle'};
const euro = new Intl.NumberFormat('fr-FR', {style: 'currency', currency: 'EUR', maximumFractionDigits: 0});
const shortDate = new Intl.DateTimeFormat('fr-FR', {day: 'numeric', month: 'short'});
const longDate = new Intl.DateTimeFormat('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
const monthName = new Intl.DateTimeFormat('fr-FR', {month: 'short'});

let lastId = 0;
let state = load();
let projection = [];

function iso(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function parseIso(text) {
    const [y, m, d] = text.split('-').map(Number);
    return new Date(y, m - 1, d);
}

function addDays(text, days) {
    const date = parseIso(text);
    date.setDate(date.getDate() + days);
    return iso(date);
}

function mondayOf(text) {
    const date = parseIso(text);
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    return iso(date);
}

function uid() {
    lastId += 1;
    return `${Date.now()}-${lastId}`;
}

function escapeHtml(text) {
    return String(text ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}

function formatShort(text) {
    return shortDate.format(parseIso(text));
}

function demoState() {
    const today = iso(new Date());
    const month = today.slice(0, 7);
    const recurrente = (libelle, sens, montant, jour, frequence = 1, fin = '') =>
        ({id: uid(), libelle, sens, montant, jour, frequence, debut: month, fin});
    const operation = (type, offset, libelle, tiers, montant) =>
        ({id: uid(), type, date: addDays(today, offset), libelle, tiers, montant, source: 'saisie'});
    return {
        settings: {
            solde: 380000, soldeDate: today, seuil: 150000, semaines: 26,
            delaiMandatement: 30, delaiPaiement: 20, delaiEncaissement: 45,
        },
        recurrentes: [
            recurrente('Paie des agents (net)', 'depense', 52000, 25),
            recurrente('Charges sociales et retraite', 'depense', 21000, 15),
            recurrente('Emprunt de la maison médicale', 'depense', 4300, 1, 1, '2041-12'),
            recurrente('Emprunt du groupe scolaire', 'depense', 9800, 30, 3, '2034-12'),
            recurrente('Énergie, eau, contrats de maintenance', 'depense', 9000, 10),
            recurrente('Douzièmes de fiscalité', 'recette', 68000, 20),
            recurrente('Dotation globale de fonctionnement', 'recette', 14500, 12),
            recurrente('Loyers de la maison médicale', 'recette', 5600, 5),
        ],
        operations: [
            operation('mandat', -18, 'Fournitures scolaires', 'Papeterie du Centre', 3200),
            operation('mandat', -9, 'Entretien de l’éclairage public', 'Lumière Services', 6800),
            operation('mandat', -3, 'Repas de la cantine', 'Restauration Collective', 11400),
            operation('engagement', -20, 'Réfection de la toiture de l’école', 'Couverture Ouest', 138000),
            operation('engagement', -5, 'Voirie : réfection d’un chemin', 'Travaux Publics Sud', 46000),
            operation('titre', -25, 'Cantine et périscolaire', 'Familles', 9800),
            operation('titre', -8, 'Location de la salle des fêtes', 'Associations', 1200),
            operation('prev-depense', 40, 'Achat d’un véhicule technique', '', 32000),
            operation('prev-recette', 75, 'Subvention du Département pour la toiture', 'Département', 55000),
            operation('prev-recette', 120, 'FCTVA', 'État', 24000),
        ],
    };
}

function load() {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (saved && saved.settings && Array.isArray(saved.recurrentes) && Array.isArray(saved.operations)) return saved;
    } catch (e) {
        // A broken save falls back to the example data.
    }
    return demoState();
}

function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function occurrences(recurrente, from, to) {
    const dates = [];
    if (!recurrente.debut || !(recurrente.montant > 0)) return dates;
    const [year, month] = recurrente.debut.split('-').map(Number);
    const step = Number(recurrente.frequence) || 1;
    for (let k = 0; k < 2000; k++) {
        const date = new Date(year, month - 1 + k * step, 1);
        const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
        date.setDate(Math.min(Number(recurrente.jour) || 1, lastDay));
        const text = iso(date);
        if (text > to || (recurrente.fin && text.slice(0, 7) > recurrente.fin)) break;
        if (text > from) dates.push(text);
    }
    return dates;
}

function cashDate(operation) {
    const s = state.settings;
    const delay = {
        engagement: Number(s.delaiMandatement) + Number(s.delaiPaiement),
        mandat: Number(s.delaiPaiement),
        titre: Number(s.delaiEncaissement),
    }[operation.type] || 0;
    return operation.date ? addDays(operation.date, delay) : null;
}

function project() {
    const s = state.settings;
    const start = s.soldeDate;
    const end = addDays(start, Number(s.semaines) * 7);
    const byDay = new Map();
    const add = (date, event) => {
        if (!byDay.has(date)) byDay.set(date, []);
        byDay.get(date).push(event);
    };
    for (const r of state.recurrentes) {
        for (const date of occurrences(r, start, end)) {
            add(date, {
                libelle: r.libelle, tiers: '', origine: `Échéance ${FREQUENCIES[r.frequence].toLowerCase()}`,
                montant: (r.sens === 'recette' ? 1 : -1) * r.montant, late: false,
            });
        }
    }
    for (const op of state.operations) {
        let date = cashDate(op);
        if (!date || !(op.montant > 0)) continue;
        const late = date <= start;
        if (late) date = addDays(start, 1);
        if (date > end) continue;
        add(date, {libelle: op.libelle, tiers: op.tiers, origine: TYPES[op.type].label, montant: TYPES[op.type].sens * op.montant, late});
    }
    const days = [];
    let solde = Number(s.solde);
    for (let date = start; date <= end; date = addDays(date, 1)) {
        const events = date === start ? [] : (byDay.get(date) || []);
        solde += events.reduce((sum, e) => sum + e.montant, 0);
        days.push({date, solde, events});
    }
    return days;
}

function renderCards(days) {
    const s = state.settings;
    const seuil = Number(s.seuil);
    const low = days.reduce((a, d) => (d.solde < a.solde ? d : a), days[0]);
    const firstBelow = days.find((d) => d.solde < seuil);
    const last = days[days.length - 1];
    const late = days.flatMap((d) => d.events).filter((e) => e.late);
    const card = (label, value, detail, warn) =>
        `<article class="card${warn ? ' card--warn' : ''}"><h3>${label}</h3><p class="card__value">${value}</p><p class="card__detail">${detail}</p></article>`;
    document.getElementById('cards').innerHTML = [
        card('Solde au Trésor', euro.format(s.solde), `au ${formatShort(s.soldeDate)}`, false),
        card('Point bas', euro.format(low.solde), `le ${formatShort(low.date)}`, low.solde < seuil),
        card('Passage sous le seuil', firstBelow ? `le ${formatShort(firstBelow.date)}` : 'Aucun',
            `seuil de ${euro.format(seuil)}`, Boolean(firstBelow)),
        card(`Dans ${s.semaines} semaines`, euro.format(last.solde), `le ${formatShort(last.date)}`, last.solde < seuil),
        card('Pièces en retard', String(late.length),
            late.length ? `${euro.format(late.reduce((sum, e) => sum + e.montant, 0))} au total` : 'selon les délais saisis', late.length > 0),
    ].join('');
}

function niceStep(raw) {
    const power = 10 ** Math.floor(Math.log10(raw));
    const f = raw / power;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * power;
}

function compact(value) {
    return `${Math.round(value / 1000).toLocaleString('fr-FR')} k€`;
}

function renderChart(days) {
    const box = document.getElementById('chart');
    const width = box.clientWidth || 900;
    const height = 320;
    const m = {left: 72, right: 16, top: 16, bottom: 28};
    const seuil = Number(state.settings.seuil);
    const values = days.map((d) => d.solde).concat(seuil);
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    const pad = (hi - lo) * 0.08 || 1000;
    const step = niceStep((hi - lo + 2 * pad) / 5);
    lo = Math.floor((lo - pad) / step) * step;
    hi = Math.ceil((hi + pad) / step) * step;
    const x = (i) => m.left + (i / (days.length - 1)) * (width - m.left - m.right);
    const y = (v) => m.top + (1 - (v - lo) / (hi - lo)) * (height - m.top - m.bottom);

    let path = `M${x(0)},${y(days[0].solde)}`;
    for (let i = 1; i < days.length; i++) path += `H${x(i)}V${y(days[i].solde)}`;
    let grid = '';
    for (let v = lo; v <= hi + 1; v += step) {
        grid += `<line class="grid" x1="${m.left}" x2="${width - m.right}" y1="${y(v)}" y2="${y(v)}"/>`
            + `<text class="axis" x="${m.left - 8}" y="${y(v) + 4}" text-anchor="end">${compact(v)}</text>`;
    }
    days.forEach((d, i) => {
        if (d.date.endsWith('-01')) {
            grid += `<line class="grid grid--month" x1="${x(i)}" x2="${x(i)}" y1="${m.top}" y2="${height - m.bottom}"/>`
                + `<text class="axis" x="${x(i) + 4}" y="${height - 8}">${monthName.format(parseIso(d.date))}</text>`;
        }
    });
    box.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <defs><clipPath id="below"><rect x="0" y="${y(seuil)}" width="${width}" height="${height}"/></clipPath></defs>
        ${grid}
        <line class="seuil" x1="${m.left}" x2="${width - m.right}" y1="${y(seuil)}" y2="${y(seuil)}"/>
        <path class="line" d="${path}"/>
        <path class="line line--below" d="${path}" clip-path="url(#below)"/>
        <line class="cursor" x1="0" x2="0" y1="${m.top}" y2="${height - m.bottom}" visibility="hidden"/>
        <rect class="hit" x="${m.left}" y="${m.top}" width="${width - m.left - m.right}" height="${height - m.top - m.bottom}"/>
    </svg><div class="tooltip" hidden></div>`;

    const svg = box.querySelector('svg');
    const cursor = box.querySelector('.cursor');
    const tooltip = box.querySelector('.tooltip');
    const hit = box.querySelector('.hit');
    hit.addEventListener('mousemove', (event) => {
        const px = event.clientX - svg.getBoundingClientRect().left;
        const i = Math.max(0, Math.min(days.length - 1, Math.round(((px - m.left) / (width - m.left - m.right)) * (days.length - 1))));
        const day = days[i];
        cursor.setAttribute('x1', x(i));
        cursor.setAttribute('x2', x(i));
        cursor.setAttribute('visibility', 'visible');
        const events = day.events.slice(0, 6).map((e) =>
            `<li><span>${escapeHtml(e.libelle)}</span><span class="${e.montant < 0 ? 'out' : 'in'}">${euro.format(e.montant)}</span></li>`).join('');
        const more = day.events.length > 6 ? `<li>… et ${day.events.length - 6} autres</li>` : '';
        tooltip.innerHTML = `<strong>${longDate.format(parseIso(day.date))}</strong>
            <p class="${day.solde < seuil ? 'out' : ''}">Solde : ${euro.format(day.solde)}</p>${events || more ? `<ul>${events}${more}</ul>` : ''}`;
        tooltip.hidden = false;
        const left = x(i) + 14 + tooltip.offsetWidth > width ? x(i) - 14 - tooltip.offsetWidth : x(i) + 14;
        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${m.top}px`;
    });
    hit.addEventListener('mouseleave', () => {
        tooltip.hidden = true;
        cursor.setAttribute('visibility', 'hidden');
    });
}

function renderWeeks(days) {
    const seuil = Number(state.settings.seuil);
    const weeks = new Map();
    for (const day of days.slice(1)) {
        const key = mondayOf(day.date);
        if (!weeks.has(key)) weeks.set(key, {entrees: 0, sorties: 0, min: day.solde, fin: day.solde});
        const week = weeks.get(key);
        for (const e of day.events) {
            if (e.montant > 0) week.entrees += e.montant;
            else week.sorties -= e.montant;
        }
        week.min = Math.min(week.min, day.solde);
        week.fin = day.solde;
    }
    document.getElementById('weeks').innerHTML = [...weeks].map(([monday, w]) =>
        `<tr class="${w.min < seuil ? 'row--warn' : ''}"><td>${formatShort(monday)}</td>
            <td class="num in">${w.entrees ? euro.format(w.entrees) : '–'}</td>
            <td class="num out">${w.sorties ? euro.format(-w.sorties) : '–'}</td>
            <td class="num">${euro.format(w.min)}</td><td class="num"><strong>${euro.format(w.fin)}</strong></td></tr>`).join('');
}

function renderMovements(days) {
    const seuil = Number(state.settings.seuil);
    const rows = days.flatMap((d) => d.events.map((e) => ({...e, date: d.date, solde: d.solde})));
    document.getElementById('movements').innerHTML = rows.map((r) =>
        `<tr><td>${formatShort(r.date)}</td>
            <td>${escapeHtml(r.libelle)}${r.tiers ? `<br><span class="muted">${escapeHtml(r.tiers)}</span>` : ''}</td>
            <td>${escapeHtml(r.origine)}${r.late ? ' <span class="tag">en retard</span>' : ''}</td>
            <td class="num ${r.montant < 0 ? 'out' : 'in'}">${euro.format(r.montant)}</td>
            <td class="num ${r.solde < seuil ? 'out' : ''}">${euro.format(r.solde)}</td></tr>`).join('')
        || '<tr><td colspan="5" class="muted">Aucun mouvement sur la période.</td></tr>';
}

function renderDashboard() {
    projection = project();
    renderCards(projection);
    renderChart(projection);
    renderWeeks(projection);
    renderMovements(projection);
}

function options(choices, selected) {
    return Object.entries(choices).map(([value, label]) =>
        `<option value="${value}"${String(value) === String(selected) ? ' selected' : ''}>${label}</option>`).join('');
}

function cashCell(operation) {
    const date = cashDate(operation);
    if (!date) return '';
    const late = date <= state.settings.soldeDate;
    return `${formatShort(date)}${late ? ' <span class="tag">en retard</span>' : ''}`;
}

function renderOperations() {
    const sorted = [...state.operations].sort((a, b) => (cashDate(a) || '').localeCompare(cashDate(b) || ''));
    const typeLabels = Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, t.label]));
    document.getElementById('operations').innerHTML = sorted.map((op) =>
        `<tr data-id="${op.id}">
            <td><select name="type">${options(typeLabels, op.type)}</select></td>
            <td><input type="date" name="date" value="${escapeHtml(op.date)}"></td>
            <td><input name="libelle" value="${escapeHtml(op.libelle)}"></td>
            <td><input name="tiers" value="${escapeHtml(op.tiers)}"></td>
            <td><input type="number" name="montant" min="0" step="1" value="${op.montant ?? ''}" class="num"></td>
            <td class="cash">${cashCell(op)}</td>
            <td><button type="button" data-action="delete" title="Supprimer">✕</button></td>
        </tr>`).join('');
}

function renderRecurrentes() {
    document.getElementById('recurrentes').innerHTML = state.recurrentes.map((r) =>
        `<tr data-id="${r.id}">
            <td><input name="libelle" value="${escapeHtml(r.libelle)}"></td>
            <td><select name="sens">${options({depense: 'Dépense', recette: 'Recette'}, r.sens)}</select></td>
            <td><input type="number" name="montant" min="0" step="1" value="${r.montant ?? ''}" class="num"></td>
            <td><input type="number" name="jour" min="1" max="31" value="${r.jour ?? ''}" class="short"></td>
            <td><select name="frequence" data-number>${options(FREQUENCIES, r.frequence)}</select></td>
            <td><input type="month" name="debut" value="${escapeHtml(r.debut)}"></td>
            <td><input type="month" name="fin" value="${escapeHtml(r.fin)}"></td>
            <td><button type="button" data-action="delete" title="Supprimer">✕</button></td>
        </tr>`).join('');
}

function renderSettings() {
    const form = document.getElementById('settings');
    for (const input of form.elements) input.value = state.settings[input.name] ?? '';
}

function renderAll() {
    renderSettings();
    renderOperations();
    renderRecurrentes();
    renderDashboard();
}

function valueOf(input) {
    if (input.type === 'number' || 'number' in input.dataset) return input.value === '' ? null : Number(input.value);
    return input.value;
}

function bindTable(tbodyId, key, onEdit) {
    const tbody = document.getElementById(tbodyId);
    tbody.addEventListener('input', (event) => {
        const row = event.target.closest('tr');
        const item = state[key].find((x) => x.id === row.dataset.id);
        if (!item || !event.target.name) return;
        item[event.target.name] = valueOf(event.target);
        save();
        renderDashboard();
        if (onEdit) onEdit(row, item);
    });
    tbody.addEventListener('click', (event) => {
        if (event.target.dataset.action !== 'delete') return;
        const id = event.target.closest('tr').dataset.id;
        state[key] = state[key].filter((x) => x.id !== id);
        save();
        renderAll();
    });
}

function parseCsv(text) {
    const content = text.replace(/^﻿/, '');
    const header = content.split(/\r?\n/)[0];
    const separator = (header.match(/;/g) || []).length >= (header.match(/,/g) || []).length ? ';' : ',';
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < content.length; i++) {
        const c = content[i];
        if (quoted) {
            if (c === '"' && content[i + 1] === '"') {
                cell += '"';
                i++;
            } else if (c === '"') {
                quoted = false;
            } else {
                cell += c;
            }
        } else if (c === '"') {
            quoted = true;
        } else if (c === separator) {
            row.push(cell);
            cell = '';
        } else if (c === '\n') {
            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
        } else if (c !== '\r') {
            cell += c;
        }
    }
    if (cell || row.length) {
        row.push(cell);
        rows.push(row);
    }
    return rows.filter((r) => r.some((c) => c.trim()));
}

function normalize(text) {
    return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
}

function parseAmount(text) {
    let clean = String(text ?? '').replace(/[\s  €]/g, '');
    if (clean.includes(',')) clean = clean.replace(/\./g, '').replace(',', '.');
    const value = Number(clean);
    return clean && Number.isFinite(value) ? Math.abs(value) : NaN;
}

function parseDate(text) {
    const value = String(text ?? '').trim();
    const french = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (french) return `${french[3]}-${french[2].padStart(2, '0')}-${french[1].padStart(2, '0')}`;
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function importCsv(file) {
    file.text().then((text) => {
        const rows = parseCsv(text);
        const header = (rows.shift() || []).map(normalize);
        const column = (...names) => header.findIndex((h) => names.includes(h));
        const at = {
            type: column('type', 'nature', 'piece'),
            date: column('date', 'date de la piece', 'date piece'),
            libelle: column('libelle', 'objet', 'designation'),
            tiers: column('tiers', 'fournisseur', 'debiteur', 'beneficiaire'),
            montant: column('montant', 'montant ttc'),
        };
        const result = document.getElementById('import-result');
        if (at.type < 0 || at.date < 0 || at.montant < 0) {
            result.textContent = 'Colonnes introuvables : le fichier doit avoir au moins type, date et montant.';
            return;
        }
        const types = {mandat: 'mandat', mandats: 'mandat', titre: 'titre', titres: 'titre', engagement: 'engagement', engagements: 'engagement'};
        const imported = [];
        let skipped = 0;
        for (const row of rows) {
            const type = types[normalize(row[at.type])];
            const date = parseDate(row[at.date]);
            const montant = parseAmount(row[at.montant]);
            if (!type || !date || !(montant > 0)) {
                skipped += 1;
                continue;
            }
            imported.push({
                id: uid(), type, date, montant, source: 'import',
                libelle: at.libelle >= 0 ? (row[at.libelle] || '').trim() : '',
                tiers: at.tiers >= 0 ? (row[at.tiers] || '').trim() : '',
            });
        }
        state.operations = state.operations.filter((o) => o.source !== 'import').concat(imported);
        save();
        renderAll();
        result.textContent = `${imported.length} pièce${imported.length > 1 ? 's' : ''} importée${imported.length > 1 ? 's' : ''}`
            + (skipped ? `, ${skipped} ligne${skipped > 1 ? 's' : ''} ignorée${skipped > 1 ? 's' : ''} (type, date ou montant illisible).` : '.');
    });
}

function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], {type: 'application/json'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `tresorerie-${iso(new Date())}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
}

function importData(file) {
    file.text().then((text) => {
        const data = JSON.parse(text);
        if (!data.settings || !Array.isArray(data.recurrentes) || !Array.isArray(data.operations)) throw new Error('format');
        state = data;
        save();
        renderAll();
    }).catch(() => alert('Ce fichier n’est pas un export de cette application.'));
}

function bindControls() {
    document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('tab--active', t === tab));
        document.querySelectorAll('[data-panel]').forEach((p) => {
            p.hidden = p.dataset.panel !== tab.dataset.tab;
        });
    }));
    document.getElementById('settings').addEventListener('input', (event) => {
        const input = event.target;
        if (input.type === 'date' && !input.value) return;
        state.settings[input.name] = valueOf(input) ?? 0;
        save();
        renderOperations();
        renderDashboard();
    });
    bindTable('operations', 'operations', (row, item) => {
        row.querySelector('.cash').innerHTML = cashCell(item);
    });
    bindTable('recurrentes', 'recurrentes');
    document.getElementById('add-operation').addEventListener('click', () => {
        state.operations.push({id: uid(), type: 'mandat', date: state.settings.soldeDate, libelle: '', tiers: '', montant: null, source: 'saisie'});
        save();
        renderOperations();
    });
    document.getElementById('add-recurrente').addEventListener('click', () => {
        state.recurrentes.push({id: uid(), libelle: '', sens: 'depense', montant: null, jour: 1, frequence: 1, debut: state.settings.soldeDate.slice(0, 7), fin: ''});
        save();
        renderRecurrentes();
    });
    document.getElementById('import-csv').addEventListener('change', (event) => {
        if (event.target.files[0]) importCsv(event.target.files[0]);
        event.target.value = '';
    });
    document.getElementById('import-json').addEventListener('change', (event) => {
        if (event.target.files[0]) importData(event.target.files[0]);
        event.target.value = '';
    });
    document.getElementById('export').addEventListener('click', exportData);
    document.getElementById('demo').addEventListener('click', () => {
        if (!confirm('Remplacer toutes les données par l’exemple ?')) return;
        state = demoState();
        save();
        renderAll();
    });
    let resizeTimer;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => renderChart(projection), 150);
    });
}

bindControls();
renderAll();
