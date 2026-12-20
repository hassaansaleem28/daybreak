import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// Callers supply fixed paths or validated IDs. Refuse aliases, pipes and shared files.
export function privateRead(path:string, max = 65536) {
  const dir = dirname(path);
  const parent = lstatSync(dir);
  if (realpathSync(dir) !== resolve(dir) || !parent.isDirectory() || parent.uid !== process.getuid?.() || parent.mode & 0o077)
    throw Error('Unsafe directory');
  const fd = openSync(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || info.mode & 0o077 || info.uid !== parent.uid || info.size > max)
      throw Error('Unsafe file');
    const data = Buffer.alloc(info.size + 1);
    if (readSync(fd,data) !== info.size) throw Error('Incomplete file');
    return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data.subarray(0,info.size));
  } finally { closeSync(fd); }
}
