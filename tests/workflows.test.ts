/** The release workflow asks for CI's jobs by their names, so a job renamed in one has to be in the other (APP-7.5). */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('APP-7.5 a release asks for the front end’s and Windows’ checks by the names CI gives them', () => {
    const [ci = '', release = ''] = ['ci', 'release'].map((name) =>
        readFileSync(`.github/workflows/${name}.yml`, 'utf8'),
    );
    const asked = /for name in (.*); do/
        .exec(release)?.[1]
        ?.match(/'[^']+'/g)
        ?.map((name) => name.slice(1, -1));
    const systems = /os: \[(.*)\]/.exec(ci)?.[1]?.split(', ') ?? [];
    const names = [...ci.matchAll(/^ {8}name: (.*)$/gm)].flatMap(([, name = '']) =>
        name.includes('${{ matrix.os }}') ? systems.map((os) => name.replace('${{ matrix.os }}', os)) : [name],
    );
    expect(asked).toHaveLength(2);
    expect(names).toEqual(expect.arrayContaining(asked ?? []));
    // Everything that builds or publishes waits for them.
    expect(release).toMatch(/^ {4}mac:\n(?: {8}.*\n)*? {8}needs: checked$/m);
    expect(release).toMatch(/^ {4}windows:\n(?: {8}.*\n)*? {8}needs: checked$/m);
    expect(release).toMatch(/^ {4}release:\n(?: {8}.*\n)*? {8}needs: \[mac, windows\]$/m);
});
