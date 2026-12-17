import { createRequire } from 'node:module';
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { z } = require('zod');
const { PROTOCOL_VERSION, schemas } = require('../bin/lib/runtime/protocol.js');

// The exported document is a contract: third-party validators and the
// terminal client's generated Rust types (tui/crates/spaces-proto/build.rs)
// are built from it. It is generated with zod's own JSON Schema support,
// and the `override` hook below keeps it the contract it has always been:
//
// - None of these Zod schemas use .strict(): the server tolerates and
//   silently strips unknown request keys, including future additive v1
//   protocol fields. So every plain object allows additional properties
//   rather than leaving that unsaid (or false), which would make strict
//   validators hard-reject payloads the server actually accepts.
// - `.int()` here means a JSON integer, not a JavaScript safe integer: the
//   ±2^53 bounds zod adds would change the Rust types, so they are dropped.
// - A record's keys are strings in JSON anyway: `propertyNames` is dropped.
// - Discriminated unions are emitted as `anyOf`, as they always were.
//
// Every schema is registered under its name and exported in one call, so
// any schema reached inside another (PaneInfo inside Snapshot, AgentState
// inside PaneInfo) becomes a `$ref` to its own definition instead of an
// inlined, unnamed copy.
const SAFE = Number.MAX_SAFE_INTEGER;
const registry = z.registry();
for (const [name, schema] of Object.entries(schemas)) registry.add(schema, { id: name });
const exported = z.toJSONSchema(registry, {
  target: 'draft-7',
  io: 'input',
  uri: (id) => `#/definitions/${id}`,
  override: ({ zodSchema, jsonSchema }) => {
    const def = zodSchema._zod.def;
    if (def.type === 'object' && jsonSchema.additionalProperties === undefined) {
      jsonSchema.additionalProperties = true;
    }
    if (jsonSchema.type === 'integer') {
      if (jsonSchema.maximum === SAFE) delete jsonSchema.maximum;
      if (jsonSchema.minimum === -SAFE) delete jsonSchema.minimum;
    }
    if (def.type === 'record') delete jsonSchema.propertyNames;
    if (jsonSchema.oneOf) {
      jsonSchema.anyOf = jsonSchema.oneOf;
      delete jsonSchema.oneOf;
    }
  },
});
const resolved = {
  definitions: Object.fromEntries(
    Object.entries(exported.schemas).map(([name, { $schema, $id, ...body }]) => [name, body]),
  ),
};

const out = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  protocol: PROTOCOL_VERSION,
  schema_version: 1,
  schemas: Object.fromEntries(
    Object.keys(schemas).map((name) => [
      name,
      {
        $ref: `#/definitions/${name}`,
        definitions: resolved.definitions,
        $schema: 'http://json-schema.org/draft-07/schema#',
      },
    ]),
  ),
};

const target = path.resolve('docs/protocol/spaces-proto.schema.json');
const json = JSON.stringify(out, null, 2) + '\n';

if (process.argv.includes('--check')) {
  const current = existsSync(target) ? readFileSync(target, 'utf-8') : '';
  if (current !== json) {
    console.error('protocol schema is stale — run: npm run proto:schema');
    process.exit(1);
  }
  console.log('protocol schema is current');
} else {
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, json);
  console.log(`wrote ${target}`);
}
