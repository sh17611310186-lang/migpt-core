import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

/**
 * 获取数据目录
 */
export function getDataDir(subdir?: string): string {
  const baseDir = process.env.MIGPT_DATA_DIR ?? join(homedir(), '.migpt');
  if (subdir) {
    return join(baseDir, subdir);
  }
  return baseDir;
}

/**
 * 读取 JSON 文件
 */
export async function readJSON<T = any>(
  filename: string,
  baseDir = getDataDir(),
): Promise<T | undefined> {
  try {
    const filepath = join(baseDir, filename);
    const content = await fs.readFile(filepath, 'utf-8');
    return JSON.parse(content);
  } catch {
    return undefined;
  }
}

/**
 * 写入 JSON 文件
 */
export async function writeJSON(
  filename: string,
  data: any,
  baseDir = getDataDir(),
): Promise<void> {
  try {
    await fs.mkdir(baseDir, { recursive: true, mode: 0o700 });
    await fs.chmod(baseDir, 0o700);
    const filepath = join(baseDir, filename);
    const temporary = join(
      baseDir,
      `.${basename(filename)}.${process.pid}.${Date.now()}.tmp`,
    );
    await fs.writeFile(temporary, JSON.stringify(data, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
    await fs.rename(temporary, filepath);
    await fs.chmod(filepath, 0o600);
  } catch (err: any) {
    console.error('❌ 写入文件失败:', err.message);
  }
}

/**
 * 检查文件是否存在
 */
export async function fileExists(filepath: string): Promise<boolean> {
  try {
    await fs.access(filepath);
    return true;
  } catch {
    return false;
  }
}

/**
 * 读取文件
 */
export async function readFile(filepath: string): Promise<Buffer> {
  return fs.readFile(filepath);
}

/**
 * 写入文件
 */
export async function writeFile(filepath: string, content: string | Buffer): Promise<void> {
  const dir = dirname(filepath);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(filepath, content);
}
