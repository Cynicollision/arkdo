/** Finds what ships in the app: npm's packages, Cargo's crates, Shiki's grammars, and Rust's own library. */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { LICENSE_FILE, type Direct, type Found } from './licenses.ts';

const read = (path: string) => readFileSync(path, 'utf8');
const json = (path: string) => JSON.parse(read(path)) as unknown;

function run(command: string, args: string[], cwd: string): string {
    return execFileSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
}

/** The license and notice files in a package's own folder. */
function licenseFiles(folder: string): Found['files'] {
    return readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
        .map((entry) => ({ name: entry.name, text: read(join(folder, entry.name)) }));
}

/** A repository as `package.json` gives it, written as a web address. */
export function webAddress(repository: unknown): string | undefined {
    const given = typeof repository === 'string' ? repository : (repository as { url?: string } | undefined)?.url;
    if (!given) return undefined;
    if (/^[\w.-]+\/[\w.-]+$/.test(given)) return `https://github.com/${given}`;
    return given
        .replace(/^git\+/, '')
        .replace(/^github:/, 'https://github.com/')
        .replace(/^(?:git|ssh):\/\/(?:git@)?/, 'https://')
        .replace(/^git@([^:]+):/, 'https://$1/')
        .replace(/\.git$/, '');
}

interface LockedPackage {
    link?: boolean;
    resolved?: string;
    dependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

interface PackageJson {
    name: string;
    version: string;
    license?: string | { type?: string };
    repository?: unknown;
    homepage?: string;
}

/** The app's npm packages, and all they bring in, with those that Arkdo's own packages use directly. */
export function npmPackages(root: string): { found: Found[]; direct: Direct[] } {
    const { packages } = json(join(root, 'package-lock.json')) as { packages: Record<string, LockedPackage> };

    /** Where Node would find a package from the one at `from`: in its own `node_modules`, or a folder's above. */
    function locate(from: string, name: string): string | undefined {
        for (let folder = from; ; folder = folder.replace(/(?:^|\/)[^/]*$/, '')) {
            const path = `${folder ? `${folder}/` : ''}node_modules/${name}`;
            const entry = packages[path];
            if (entry) return entry.link ? entry.resolved : path;
            if (!folder) return undefined;
        }
    }

    const reached = new Set<string>();
    const direct = new Map<string, Direct>();
    const isOwn = (path: string) => !path.includes('node_modules/');
    function reach(path: string): void {
        if (reached.has(path)) return;
        reached.add(path);
        const locked = packages[path] ?? {};
        const optional = { ...locked.optionalDependencies };
        for (const name of Object.keys(locked.peerDependencies ?? {})) {
            if (locked.peerDependenciesMeta?.[name]?.optional) optional[name] = '';
        }
        for (const name of Object.keys({ ...locked.dependencies, ...locked.peerDependencies, ...optional })) {
            const at = locate(path, name);
            // One that's optional, and for another system or not asked for, isn't installed.
            if (at === undefined || !existsSync(join(root, at))) {
                if (name in optional) continue;
                throw new Error(`${path} needs ${name}, which isn't installed. Run npm install.`);
            }
            if (isOwn(path) && !isOwn(at)) {
                const { version } = json(join(root, at, 'package.json')) as PackageJson;
                direct.set(at, { name, version });
            }
            reach(at);
        }
    }
    reach('app');

    const found = [...reached]
        .filter((path) => !isOwn(path))
        .map((path): Found => {
            const about = json(join(root, path, 'package.json')) as PackageJson;
            return {
                name: about.name,
                version: about.version,
                source: webAddress(about.repository) ?? about.homepage,
                license: typeof about.license === 'object' ? about.license.type : about.license,
                files: licenseFiles(join(root, path)),
                code: packages[path]?.resolved,
            };
        });
    return { found, direct: [...direct.values()] };
}

interface Metadata {
    packages: {
        id: string;
        name: string;
        version: string;
        license: string | null;
        repository: string | null;
        homepage: string | null;
        manifest_path: string;
    }[];
    resolve: { nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[] };
}

/**
 * The crates in the app for a system, with those that Arkdo's core uses directly on any. Those that only run while
 * it's built are left out, but not the macros', whose code ends up in it.
 */
export function crates(root: string, target: string): { found: Found[]; direct: Direct[] } {
    const metadata = JSON.parse(run('cargo', ['metadata', '--format-version', '1', '--locked'], root)) as Metadata;
    const tree = ['tree', '--locked', '-p', 'arkdo', '-e', 'normal', '--target', target, '--prefix', 'none'];
    const shipped = new Set(
        run('cargo', [...tree, '-f', '{p}'], root)
            .split('\n')
            .flatMap((line) => /^(\S+) v(\S+)/.exec(line)?.slice(1, 3).join(' ') ?? []),
    );
    const own = metadata.packages.find(({ name }) => name === 'arkdo');
    const found = metadata.packages
        .filter((crate) => crate !== own && shipped.has(`${crate.name} ${crate.version}`))
        .map((crate): Found => ({
            name: crate.name,
            version: crate.version,
            source: crate.repository ?? crate.homepage ?? undefined,
            license: crate.license ?? undefined,
            files: licenseFiles(dirname(crate.manifest_path)),
            code: `https://crates.io/crates/${crate.name}/${crate.version}`,
        }));
    if (!own || found.length !== shipped.size - 1) throw new Error('cargo tree and cargo metadata list other crates');

    const used = metadata.resolve.nodes.find(({ id }) => id === own.id)?.deps ?? [];
    const direct = used
        .filter(({ dep_kinds }) => dep_kinds.some(({ kind }) => kind === null))
        .flatMap(({ pkg }) => metadata.packages.find(({ id }) => id === pkg) ?? [])
        .map(({ name, version }) => ({ name, version }));
    return { found, direct };
}

/**
 * The tools that build the interface and leave a few lines of their own in it: Vite's, which load a part of the app
 * ahead of its use, and Rolldown's, which join modules of different kinds. Neither is among the app's dependencies.
 */
export function buildHelpers(root: string): Found[] {
    return ['vite', 'rolldown'].map((name) => {
        const folder = join(root, 'node_modules', name);
        const about = json(join(folder, 'package.json')) as PackageJson;
        return {
            name: `${name} (its helpers)`,
            version: about.version,
            source: webAddress(about.repository) ?? about.homepage,
            license: typeof about.license === 'object' ? about.license.type : about.license,
            files: licenseFiles(folder).map((file) => ({
                ...file,
                // Vite's goes on with the licenses of what only the tool itself has.
                text: file.text.split(/^# Licenses of bundled dependencies/m)[0] ?? '',
            })),
        };
    });
}

/** The system Rust builds for here, when the build doesn't name one. */
export function hostTarget(): string {
    const host = /^host: (.*)$/m.exec(run('rustc', ['-vV'], '.'))?.[1];
    if (!host) throw new Error("rustc doesn't say what it builds for");
    return host;
}

/**
 * The license of each grammar in the notices of `tm-grammars`, where Shiki takes its grammars from. Shiki's own
 * package doesn't carry them.
 */
export function grammarNotices(notice: string): Map<string, Pick<Found, 'license' | 'files'>> {
    const notices = new Map<string, Pick<Found, 'license' | 'files'>>();
    for (const section of notice.split(/^={20,}\n(?=Files: )/m)) {
        const [, files, license, text] =
            /^\s*Files:\s+(.*)\nLicense:.*\nSPDX:\s+(.*)\n-+\n([\s\S]*)$/.exec(section) ?? [];
        if (!files || !text) continue;
        for (const file of files.split(',')) {
            notices.set(file.trim().replace(/\.json$/, ''), {
                // What GitHub says of a file it can't place, whose own words then say which license it is.
                license: license === 'NOASSERTION' ? undefined : license,
                files: [{ name: 'LICENSE', text }],
            });
        }
    }
    return notices;
}

/** The grammars that ship: all of Shiki's but those `leftOut`, and those that only gather others. */
export async function grammars(root: string, leftOut: ReadonlySet<string>): Promise<Found[]> {
    const { grammars: known, injections } = await import('tm-grammars');
    const sources = new Map([...known, ...injections].map(({ name, source }) => [name, source]));
    const notices = grammarNotices(read(join(root, 'node_modules/tm-grammars/NOTICE')).replaceAll('\r\n', '\n'));
    const folder = join(root, 'node_modules/@shikijs/langs/dist');
    return readdirSync(folder)
        .flatMap((file) => /^(.*)\.mjs$/.exec(file)?.[1] ?? [])
        .filter((name) => !leftOut.has(name) && read(join(folder, `${name}.mjs`)).includes('JSON.parse('))
        .map((name) => {
            const { license, files = [] } = notices.get(name) ?? {};
            return { name, source: sources.get(name), license, files };
        });
}

const plainText = (html: string) =>
    html
        .replace(/<[^>]+>/g, '')
        .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&');

/** Rust's own library, and what it's built from, whose notices come with the compiler. */
export function rustLibrary(): { version: string; texts: string[] } {
    const folder = join(run('rustc', ['--print', 'sysroot'], '.').trim(), 'share/doc/rust');
    const version = /^release: (.*)$/m.exec(run('rustc', ['-vV'], '.'))?.[1] ?? '';
    const [own = '', others = ''] = read(join(folder, 'COPYRIGHT-library.html')).split(/<h2 id="out-of-tree[^>]*>/);
    const inTree = plainText(own.slice(own.indexOf('<h2 id="longer-version">')))
        .replace(/^[^\S\n]+/gm, '')
        .replace(/\n{2,}/g, '\n');
    // Its files' licenses are named there, and their texts are files of their own.
    const named = readdirSync(join(folder, 'licenses')).filter((file) => inTree.includes(file.replace(/\.txt$/, '')));
    const notices = [...others.matchAll(/<pre>([\s\S]*?)<\/pre>/g)].map(([, text = '']) => plainText(text));
    if (version === '' || named.length === 0 || notices.length === 0) {
        throw new Error(`Rust's own notices, in ${folder}, aren't written as they were`);
    }
    return { version, texts: [inTree, ...named.map((file) => read(join(folder, 'licenses', file))), ...notices] };
}
