// Tests du calcul CP 140.03 — lancer avec : npm test (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDaily, nightMinutes } from './timesheet.js';

const row = (act, start, end, depart = 'Brussel', arrivee = 'Brussel') => ({
  'Activité': act, 'Heure de début': start, 'Heure de fin': end,
  'Position de départ': depart, 'Emplacement de fin': arrivee,
});
const day = (rows) => computeDaily(rows, null, null).breakdown;

test('(a) shift 19:00 → 00:00 : 5 h de travail dont 4 h de nuit', () => {
  const [d] = day([row('Conduite', '01/07/26 19:00', '02/07/26 00:00')]);
  assert.equal(d.date, '01.07.26');
  assert.equal(d.tempsTravail, 5);
  assert.equal(d.heureNuit, 4);
});

test('(b) pause de 45 min entre 20:00 et 06:00 : retirée de la disponibilité ET des heures de nuit', () => {
  const [d] = day([
    row('Conduite', '01/07/26 20:00', '01/07/26 22:30'),
    row('Repos', '01/07/26 22:30', '01/07/26 23:15'),
    row('Conduite', '01/07/26 23:15', '02/07/26 02:00'),
  ]);
  assert.equal(d.tempsTravail, 5.25);   // 2 h 30 + 2 h 45
  assert.equal(d.disponibilite, 0);     // 45 min de repos − 45 min de pause
  assert.equal(d.heureNuit, 5.25);      // avant correction : 6,00 (la pause restait en nuit)
});

test('(b bis) pause prise de jour : les heures de nuit ne sont pas réduites', () => {
  const [d] = day([
    row('Conduite', '01/07/26 15:00', '01/07/26 17:30'),
    row('Repos', '01/07/26 17:30', '01/07/26 18:15'),
    row('Conduite', '01/07/26 18:15', '01/07/26 22:00'),
  ]);
  assert.equal(d.tempsTravail, 6.25);
  assert.equal(d.heureNuit, 2);         // 20:00 → 22:00
});

test('(c) nuit à cheval sur minuit (20:06 → 01:13) : comptée une seule fois, sur le jour de début', () => {
  const rows = [
    row('Conduite', '30/06/26 20:06', '30/06/26 23:39'),
    row('Conduite', '30/06/26 23:39', '01/07/26 01:13'),
    row('Travail', '01/07/26 01:13', '01/07/26 01:17'),
  ];
  const days = day(rows);
  assert.equal(days.length, 1);
  assert.equal(days[0].date, '30.06.26');
  // 20:06→23:39 = 213 min, 23:39→01:13 = 94 min, 01:13→01:17 = 4 min → 311 min = 5,18 h
  assert.equal(days[0].tempsTravail, 5.18);
  assert.equal(days[0].heureNuit, 5.18); // tout est entre 20:00 et 06:00, minuit compris
  // 23:00 → 01:00 : exactement 120 minutes de nuit, sans perte ni doublon à minuit
  assert.equal(nightMinutes(new Date(2026, 5, 30, 23, 0), new Date(2026, 6, 1, 1, 0)), 120);
});

test('les heures de nuit ne dépassent jamais le temps de service', () => {
  for (const d of day([
    row('Conduite', '01/07/26 21:00', '02/07/26 02:00'),
    row('Disponibilité', '02/07/26 02:00', '02/07/26 02:30'),
    row('Conduite', '02/07/26 02:30', '02/07/26 04:00'),
  ])) {
    assert.ok(d.heureNuit <= d.tempsTravail + d.disponibilite + 1e-9);
    assert.ok(d.heureNuit >= 0);
  }
});

// ─── Services (anomalie signalée sur l'export de F. Yousfi, novembre 2026) ───

test('journée coupée (matin + soir) : un seul jour, la coupure de midi n\'est pas payée', () => {
  const days = day([
    row('Conduite', '03/11/26 05:40', '03/11/26 10:35'),
    row('Repos', '03/11/26 10:35', '03/11/26 19:00'),   // coupure de midi : hors service
    row('Conduite', '03/11/26 19:01', '03/11/26 23:17'),
  ]);
  assert.equal(days.length, 1);
  assert.equal(days[0].date, '03.11.26');
  assert.equal(days[0].tempsTravail, 9.18);              // 4 h 55 + 4 h 16
  assert.equal(days[0].disponibilite, 0);                // la coupure de 8 h 25 n'est pas de la disponibilité
});

test('repos de nuit court (7 h 30) entre deux jours : les deux jours restent séparés', () => {
  const days = day([
    row('Conduite', '02/11/26 19:00', '02/11/26 22:10'),
    row('Conduite', '03/11/26 05:41', '03/11/26 10:35'),
  ]);
  assert.deepEqual(days.map((d) => d.date), ['02.11.26', '03.11.26']); // avant : tout sur le 02.11
  assert.equal(days[0].tempsTravail, 3.17);
  assert.equal(days[1].tempsTravail, 4.9);
});

test('repos de 6 h la nuit entre deux services : ni disponibilité ni heures de nuit', () => {
  const days = day([
    row('Conduite', '23/11/26 19:08', '23/11/26 23:04'),
    row('Repos', '23/11/26 23:04', '24/11/26 05:22'),
    row('Conduite', '24/11/26 05:22', '24/11/26 05:44'),
  ]);
  assert.deepEqual(days.map((d) => d.date), ['23.11.26', '24.11.26']);
  assert.equal(days[0].disponibilite, 0);                // avant : 6,30 h de disponibilité
  assert.equal(days[0].heureNuit, 3.07);                 // 20:00 → 23:04 seulement (avant : + 6 h 18 de repos)
});

test('service de nuit à cheval sur minuit puis reprise le lendemain midi : deux jours', () => {
  const days = day([
    row('Conduite', '20/11/26 19:06', '21/11/26 00:13'),
    row('Conduite', '21/11/26 12:07', '21/11/26 13:05'),
  ]);
  assert.deepEqual(days.map((d) => d.date), ['20.11.26', '21.11.26']);
  assert.equal(days[0].tempsTravail, 5.12);
  assert.equal(days[0].heureNuit, 4.22);                 // 20:00 → 00:13
});

test('petit repos pendant le service : reste compté en disponibilité', () => {
  const [d] = day([
    row('Conduite', '01/12/26 06:05', '01/12/26 07:50'),
    row('Repos', '01/12/26 07:50', '01/12/26 08:02'),
    row('Travail', '01/12/26 08:02', '01/12/26 08:23'),
  ]);
  assert.equal(d.disponibilite, 0.2);                    // 12 min
});
