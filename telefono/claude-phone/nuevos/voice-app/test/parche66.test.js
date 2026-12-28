// Parche 66: a quién le coge el teléfono Jarvis.
const test = require('node:test');
const assert = require('node:assert');
const { puedeLlamar, handleInvite } = require('../lib/sip-handler');

test('sin lista, a todas; con lista, solo a esas', () => {
  assert.equal(puedeLlamar('100', ''), true);
  assert.equal(puedeLlamar('100', '100, 200'), true);
  assert.equal(puedeLlamar('10', '100,200'), false);
  assert.equal(puedeLlamar('unknown', '100'), false);
});

test('a quien no está se le rechaza sin descolgar', async () => {
  process.env.SOLO_LLAMAN = '100';
  const enviados = [];
  const req = { get: (h) => (h === 'From' ? '<sip:300@x>;tag=1' : '<sip:999@x>') };
  const r = await handleInvite(req, { send: (n) => enviados.push(n) }, {
    mediaServer: { connectCaller() { throw new Error('no debería descolgar'); } },
  });
  delete process.env.SOLO_LLAMAN;
  assert.deepEqual([r, enviados], [null, [403]]);
});
