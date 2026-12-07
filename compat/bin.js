// npm pack and publish: put the old entry point in the tarball, then take it out of the checkout.
import fs from 'node:fs';

const bin = new URL('../bin/', import.meta.url);
if (process.argv[2] === 'add') {
  fs.mkdirSync(bin, { recursive: true });
  fs.copyFileSync(new URL('devstory.js', import.meta.url), new URL('devstory.js', bin));
} else {
  fs.rmSync(bin, { recursive: true, force: true });
}
