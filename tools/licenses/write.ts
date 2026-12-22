/**
 * Writes the licenses' file (APP-6.2) for the system the app is built for, and fails, naming each item, when one has
 * no license text or `CREDITS.md` lacks something used directly. `npm run licenses` runs it, and so does every build
 * of the app, which bundles the file (`app/src-tauri/tauri.build.conf.json`).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEFT_OUT_GRAMMARS } from '../../packages/render/src/grammars.ts';
import { buildHelpers, crates, grammars, hostTarget, npmPackages, rustLibrary } from './gather.ts';
import { licensesFile, settle, tidy, uncredited, type Found, type Item, type Settled } from './licenses.ts';
import { CRATES, GRAMMARS, OTHERS, PACKAGES, WINDOWS } from './settled.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const file = join(root, 'app/src-tauri/gen/THIRD-PARTY-LICENSES.txt');
// Tauri names the system it's building for.
const target = process.env.TAURI_ENV_TARGET_TRIPLE ?? hostTarget();

// The same on every system, with 0.9 before 0.10.
const order = new Intl.Collator('en', { numeric: true });

const problems: string[] = [];
function items(found: readonly Found[], settled: Readonly<Record<string, Settled>> = {}): Item[] {
    return found
        .flatMap((one) => {
            const item = settle(one, settled[one.name]);
            if (!('problem' in item)) return item;
            problems.push(item.problem);
            return [];
        })
        .sort((a, b) => order.compare(a.name, b.name) || order.compare(a.version ?? '', b.version ?? ''));
}

const npm = npmPackages(root);
const cargo = crates(root, target);
const rust = rustLibrary();
const groups = [
    {
        title: 'The core: Rust',
        items: [
            {
                name: "Rust's standard library",
                version: rust.version,
                source: 'https://github.com/rust-lang/rust',
                uses: ['MIT'],
                offered: 'MIT OR Apache-2.0',
                texts: [...new Set(rust.texts.map(tidy))],
            },
            ...items(cargo.found, CRATES),
            ...(target.includes('windows') ? items(WINDOWS) : []),
        ],
    },
    {
        title: 'The interface and the renderer: JavaScript',
        items: items([...npm.found, ...buildHelpers(root)], PACKAGES),
    },
    { title: "Code highlighting's grammars", items: items(await grammars(root, LEFT_OUT_GRAMMARS), GRAMMARS) },
    { title: 'Icons and themes', items: items(OTHERS) },
];
problems.push(...uncredited([...npm.direct, ...cargo.direct], readFileSync(join(root, 'CREDITS.md'), 'utf8')));

if (problems.length > 0) {
    console.error(`The licenses' file can't be written (tools/licenses/settled.ts):\n- ${problems.join('\n- ')}`);
    process.exit(1);
}
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, licensesFile(groups));
console.log(`Wrote the licenses of ${groups.flatMap((group) => group.items).length} items for ${target}.`);
