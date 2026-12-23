// Every shipped launch config must actually point at the server (INIT-020).
// Unit, smoke and pack tests all start the server directly, so a broken
// .mcp.json passed every gate while Claude Code could not connect at all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => JSON.parse(readFileSync(join(ROOT, f), 'utf8')).mcpServers.honk;

// Mimics Claude Code's ${VAR} / ${VAR:-default} expansion.
const expand = (s, env) => s.replace(/\$\{(\w+)(?::-([^}]*))?\}/g, (m, k, d) => env[k] ?? d ?? m);

const SURFACES = [
  ['project (.mcp.json), variable set',   '.mcp.json',                  { CLAUDE_PROJECT_DIR: ROOT }],
  ['project (.mcp.json), variable unset', '.mcp.json',                  {}],
  ['plugin (plugin.json)',                '.claude-plugin/plugin.json', { CLAUDE_PLUGIN_ROOT: ROOT }],
];

for (const [name, file, vars] of SURFACES) {
  test(`${name} launches a server that lists tools`, async () => {
    const cfg  = read(file);
    const args = cfg.args.map(a => expand(a, vars));
    assert.ok(!args.join(' ').includes('${'), `unexpanded variable in ${args}`);
    assert.ok(existsSync(resolve(ROOT, args[0])), `${args[0]} does not exist`);
    const data = mkdtempSync(join(tmpdir(), 'honk-surface-'));
    const client = new Client({ name: 'surface-test', version: '0' });
    try {
      await client.connect(new StdioClientTransport({
        command: process.execPath, args, cwd: ROOT, stderr: 'ignore',
        env: { ...process.env, HONK_DATA_DIR: data },
      }));
      assert.ok((await client.listTools()).tools.length > 0);
    } finally {
      await client.close();
      rmSync(data, { recursive: true, force: true });
    }
  });
}

test('no launch config passes ${VAR} credentials (unset ones arrive as literals)', () => {
  for (const f of ['.mcp.json', '.claude-plugin/plugin.json', 'claude_desktop_config.json'])
    assert.equal(read(f).env, undefined, f);
});

test('the Desktop config never lets npx download an unrelated "honk" package', () => {
  const { command, args } = read('claude_desktop_config.json');
  assert.equal(command, 'npx');
  assert.ok(args.includes('--no') && !args.includes('-y') && !args.includes('--yes'));
});
