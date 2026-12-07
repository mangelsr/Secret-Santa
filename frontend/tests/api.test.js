import { expect, test } from 'vitest';

import {
  createGroup,
  executeDraw,
  getGroupDetails,
  registerParticipant,
  removeParticipant,
  updateParticipant,
} from '../src/services/api.js';

function withMockFetch(handler, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      globalThis.fetch = originalFetch;
    });
}

test('createGroup sends POST with JSON payload and handles error responses', async () => {
  await withMockFetch(
    async (url, init) => {
      expect(url).toBe('http://localhost:8000/api/v1/groups');
      expect(init.method).toBe('POST');
      expect(JSON.parse(init.body)).toEqual({
        name: 'Familia',
        admin_email: 'admin@example.com',
        admin_passcode: '1234',
      });
      return new Response(JSON.stringify({ group_id: 'g-abc', status: 'OPEN' }), { status: 201 });
    },
    async () => {
      const res = await createGroup('Familia', 'admin@example.com', '1234');
      expect(res.group_id).toBe('g-abc');
    },
  );

  await withMockFetch(
    async () => new Response(JSON.stringify({ detail: 'Invalid group' }), { status: 400 }),
    async () => {
      await expect(createGroup('X', 'a@b.com', '1234')).rejects.toThrow('Invalid group');
    },
  );

  await withMockFetch(
    async () => new Response(JSON.stringify({}), { status: 500 }),
    async () => {
      await expect(createGroup('X', 'a@b.com', '1234')).rejects.toThrow('Error al crear el grupo');
    },
  );
});

test('registerParticipant includes edit_passcode only when non-empty and propagates errors', async () => {
  const bodies = [];
  await withMockFetch(
    async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ participant_id: 'p-1' }), { status: 201 });
    },
    async () => {
      await registerParticipant('g-1', 'Ana', 'ana@example.com', ['p-0'], '   ');
      await registerParticipant('g-1', 'Luis', 'luis@example.com', [], '9876');
      expect('edit_passcode' in bodies[0]).toBe(false);
      expect(bodies[1].edit_passcode).toBe('9876');
    },
  );

  await withMockFetch(
    async () => new Response(JSON.stringify({ detail: 'Duplicate email' }), { status: 400 }),
    async () => {
      await expect(registerParticipant('g-1', 'Ana', 'ana@example.com')).rejects.toThrow('Duplicate email');
    },
  );

  await withMockFetch(
    async () => new Response(JSON.stringify({}), { status: 500 }),
    async () => {
      await expect(registerParticipant('g-1', 'Ana', 'ana@example.com')).rejects.toThrow(
        'Error al inscribirse',
      );
    },
  );
});

test('updateParticipant sends X-Admin-Passcode header, supports null email, and propagates errors', async () => {
  await withMockFetch(
    async (url, init) => {
      expect(url).toBe('http://localhost:8000/api/v1/groups/g-1/participants/p-2');
      expect(init.method).toBe('PUT');
      expect(init.headers['X-Admin-Passcode']).toBe('pin123');
      expect(JSON.parse(init.body)).toEqual({
        name: 'Carlos',
        email: null,
        excluded_participant_ids: ['p-1'],
      });
      return new Response(JSON.stringify({ participant_id: 'p-2' }), { status: 200 });
    },
    async () => {
      const res = await updateParticipant('g-1', 'p-2', 'Carlos', null, ['p-1'], 'pin123');
      expect(res.participant_id).toBe('p-2');
    },
  );

  await withMockFetch(
    async () => new Response(JSON.stringify({ detail: 'Forbidden' }), { status: 401 }),
    async () => {
      await expect(updateParticipant('g-1', 'p-2', 'Carlos', 'c@b.com', [], 'bad')).rejects.toThrow('Forbidden');
    },
  );

  await withMockFetch(
    async (_url, init) => {
      expect('X-Admin-Passcode' in init.headers).toBe(false);
      return new Response(JSON.stringify({}), { status: 500 });
    },
    async () => {
      await expect(updateParticipant('g-1', 'p-2', 'Carlos', '', [], '')).rejects.toThrow(
        'Error al actualizar participante',
      );
    },
  );
});

test('removeParticipant sends DELETE with X-Admin-Passcode header and surfaces backend error', async () => {
  await withMockFetch(
    async (_url, init) => {
      expect(init.method).toBe('DELETE');
      expect(init.headers['X-Admin-Passcode']).toBe('admin123');
      return new Response(null, { status: 204 });
    },
    async () => {
      await expect(removeParticipant('g-1', 'p-2', 'admin123')).resolves.toBe(true);
    },
  );

  await withMockFetch(
    async (_url, init) => {
      expect(init.method).toBe('DELETE');
      expect(init.headers['X-Admin-Passcode']).toBe('wrong');
      return new Response(JSON.stringify({ detail: 'Incorrect admin passcode' }), { status: 401 });
    },
    async () => {
      await expect(removeParticipant('g-1', 'p-2', 'wrong')).rejects.toThrow('Incorrect admin passcode');
    },
  );

  await withMockFetch(
    async (_url, init) => {
      expect('X-Admin-Passcode' in init.headers).toBe(false);
      return new Response(JSON.stringify({}), { status: 500 });
    },
    async () => {
      await expect(removeParticipant('g-1', 'p-2', '')).rejects.toThrow('Error al eliminar participante');
    },
  );
});

test('getGroupDetails and executeDraw propagate responses and errors', async () => {
  await withMockFetch(
    async (url, init) => {
      if (!init) {
        expect(url).toBe('http://localhost:8000/api/v1/groups/g-1');
        return new Response(JSON.stringify({ group_id: 'g-1', participants: [] }), { status: 200 });
      }
      expect(url).toBe('http://localhost:8000/api/v1/groups/g-1/draw');
      expect(init.method).toBe('POST');
      return new Response(JSON.stringify({ status: 'CLOSED', emails_sent: 3 }), { status: 200 });
    },
    async () => {
      const group = await getGroupDetails('g-1');
      expect(group.group_id).toBe('g-1');
      const draw = await executeDraw('g-1', 'admin123');
      expect(draw.status).toBe('CLOSED');
    },
  );

  await withMockFetch(
    async (url) => {
      if (url.endsWith('/draw')) {
        return new Response(JSON.stringify({ detail: 'Need 3 participants' }), { status: 400 });
      }
      return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 });
    },
    async () => {
      await expect(getGroupDetails('g-404')).rejects.toThrow('Not found');
      await expect(executeDraw('g-1', 'admin123')).rejects.toThrow('Need 3 participants');
    },
  );

  await withMockFetch(
    async () => new Response(JSON.stringify({}), { status: 500 }),
    async () => {
      await expect(getGroupDetails('g-500')).rejects.toThrow('Grupo no encontrado');
      await expect(executeDraw('g-1', 'admin123')).rejects.toThrow('Error al ejecutar el sorteo');
    },
  );
});
