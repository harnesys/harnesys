import { expect, test } from 'bun:test';
import { FleetHubAdapter } from './fleet-hub.adapter.ts';
import { MemoryHubNodes, NoopHubCommands, NoopHubEvents, NoopHubStore } from './fleet-hub.fakes.ts';

const ORG_ID = 'org-a';
const NODE_ID = 'node-a';

function createHub(): FleetHubAdapter {
  return new FleetHubAdapter(
    new MemoryHubNodes(),
    new NoopHubStore(),
    new NoopHubCommands(),
    new NoopHubEvents(),
  );
}

test('reconnect race: superseded socket closing does not detach the newer live socket', async () => {
  const hub = createHub();
  let firstClosed = 0;
  let secondClosed = 0;
  const firstSent: string[] = [];
  const secondSent: string[] = [];

  const firstConnId = hub.attachPeer(
    ORG_ID,
    NODE_ID,
    (payload) => firstSent.push(payload),
    () => {
      firstClosed += 1;
    },
  );
  const secondConnId = hub.attachPeer(
    ORG_ID,
    NODE_ID,
    (payload) => secondSent.push(payload),
    () => {
      secondClosed += 1;
    },
  );

  expect(firstConnId).not.toBe(secondConnId);
  expect(firstClosed).toBe(1);
  expect(secondClosed).toBe(0);
  expect(hub.hasPeer(ORG_ID, NODE_ID)).toBe(true);

  // Delayed onClose from superseded socket 1 must not detach socket 2.
  hub.detachPeer(ORG_ID, NODE_ID, firstConnId);
  expect(hub.hasPeer(ORG_ID, NODE_ID)).toBe(true);

  await hub.routeCommand(ORG_ID, NODE_ID, { type: 'NODE_RESUME' });
  expect(firstSent).toHaveLength(0);
  expect(secondSent).toHaveLength(1);

  // Matching connectionId detaches socket 2 cleanly.
  hub.detachPeer(ORG_ID, NODE_ID, secondConnId);
  expect(hub.hasPeer(ORG_ID, NODE_ID)).toBe(false);
});

test('reconnect race: synchronous onClose fired inside previous closer preserves the new socket', async () => {
  const hub = createHub();
  let firstConnId = '';
  const secondSent: string[] = [];

  firstConnId = hub.attachPeer(
    ORG_ID,
    NODE_ID,
    () => {},
    () => {
      hub.detachPeer(ORG_ID, NODE_ID, firstConnId);
    },
  );
  hub.attachPeer(ORG_ID, NODE_ID, (payload) => secondSent.push(payload));

  expect(hub.hasPeer(ORG_ID, NODE_ID)).toBe(true);
  await hub.routeCommand(ORG_ID, NODE_ID, { type: 'NODE_RESUME' });
  expect(secondSent).toHaveLength(1);
});

test('multi-org worker with the same nodeId keeps independent peer entries and proxy routing', async () => {
  const hub = createHub();
  const orgASent: string[] = [];
  const orgBSent: string[] = [];
  let orgAClosed = 0;
  let orgBClosed = 0;

  hub.attachPeer(
    'org-a',
    NODE_ID,
    (payload) => orgASent.push(payload),
    () => {
      orgAClosed += 1;
    },
  );
  hub.attachPeer(
    'org-b',
    NODE_ID,
    (payload) => orgBSent.push(payload),
    () => {
      orgBClosed += 1;
    },
  );

  expect(orgAClosed).toBe(0);
  expect(orgBClosed).toBe(0);
  expect(hub.hasPeer('org-a', NODE_ID)).toBe(true);
  expect(hub.hasPeer('org-b', NODE_ID)).toBe(true);
  expect(hub.peerNodeIds('org-a')).toEqual([NODE_ID]);
  expect(hub.peerNodeIds('org-b')).toEqual([NODE_ID]);

  await hub.routeCommand('org-a', NODE_ID, { type: 'NODE_DRAIN' });
  await hub.routeCommand('org-b', NODE_ID, { type: 'NODE_RESUME' });
  expect(orgASent).toHaveLength(1);
  expect(JSON.parse(orgASent[0] ?? '{}')).toMatchObject({ command: { type: 'NODE_DRAIN' } });
  expect(orgBSent).toHaveLength(1);
  expect(JSON.parse(orgBSent[0] ?? '{}')).toMatchObject({ command: { type: 'NODE_RESUME' } });

  const proxyPromise = hub.requestHttpProxy(
    'org-a',
    NODE_ID,
    { method: 'GET', path: '/api/orgs/org-a/sources/s1/worktrees' },
    5000,
  );
  expect(orgASent).toHaveLength(2);
  expect(orgBSent).toHaveLength(1);
  const proxyFrame = JSON.parse(orgASent[1] ?? '{}') as { command: { requestId: string } };

  // Same nodeId on org-b cannot spoof org-a's proxy result.
  const spoofedByOtherOrg = hub.resolveProxyResult(
    proxyFrame.command.requestId,
    { status: 200, body: Buffer.from('evil').toString('base64'), contentType: 'text/plain' },
    { orgId: 'org-b', nodeId: NODE_ID },
  );
  expect(spoofedByOtherOrg).toBe(false);

  // Genuine response from (org-a, NODE_ID) resolves the request.
  const accepted = hub.resolveProxyResult(
    proxyFrame.command.requestId,
    { status: 200, body: Buffer.from('legit').toString('base64'), contentType: 'text/plain' },
    { orgId: 'org-a', nodeId: NODE_ID },
  );
  expect(accepted).toBe(true);
  const proxyResult = await proxyPromise;
  expect(Buffer.from(proxyResult.body, 'base64').toString('utf8')).toBe('legit');

  // Closing org-a peer does not close org-b peer.
  hub.closePeer('org-a', NODE_ID);
  expect(orgAClosed).toBe(1);
  expect(orgBClosed).toBe(0);
  expect(hub.hasPeer('org-a', NODE_ID)).toBe(false);
  expect(hub.hasPeer('org-b', NODE_ID)).toBe(true);
});

test('spoofed HTTP_PROXY_RESULT from another worker is rejected and preserves the pending request', async () => {
  const hub = createHub();
  const workerASent: string[] = [];
  hub.attachPeer(ORG_ID, 'worker-a', (payload) => workerASent.push(payload));
  hub.attachPeer(ORG_ID, 'worker-b', () => {});

  const pending = hub.requestHttpProxy(
    ORG_ID,
    'worker-a',
    { method: 'GET', path: '/api/orgs/org-a/sources/s1/worktrees' },
    5000,
  );
  const sentFrame = JSON.parse(workerASent[0] ?? '{}') as { command: { requestId: string } };
  const requestId = sentFrame.command.requestId;

  const rejected = hub.resolveProxyResult(
    requestId,
    { status: 200, body: Buffer.from('spoofed').toString('base64'), contentType: 'text/plain' },
    { orgId: ORG_ID, nodeId: 'worker-b' },
  );
  expect(rejected).toBe(false);

  const accepted = hub.resolveProxyResult(
    requestId,
    { status: 200, body: Buffer.from('authentic').toString('base64'), contentType: 'text/plain' },
    { orgId: ORG_ID, nodeId: 'worker-a' },
  );
  expect(accepted).toBe(true);
  const result = await pending;
  expect(Buffer.from(result.body, 'base64').toString('utf8')).toBe('authentic');
});
