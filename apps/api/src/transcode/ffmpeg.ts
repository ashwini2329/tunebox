import { execFile } from 'node:child_process';
import { open } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
const TIMEOUT_MS = 5 * 60_000;
export const MAX_DURATION_SECONDS = 20 * 60;

/** A problem with the file itself: report it to the uploader and do not retry. */
export class InvalidAudio extends Error {}

/**
 * Identifies the container from its first bytes. FFmpeg is then told which
 * demuxer to use, so an upload cannot pose as a playlist that reads local files.
 */
export async function sniffFormat(path: string): Promise<string | null> {
  const file = await open(path, 'r');
  const head = Buffer.alloc(12);
  try {
    await file.read(head, 0, 12, 0);
  } finally {
    await file.close();
  }
  const ascii = (from: number, to: number) => head.toString('latin1', from, to);
  if (ascii(0, 3) === 'ID3') return 'mp3';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wav';
  if (ascii(0, 4) === 'fLaC') return 'flac';
  if (ascii(0, 4) === 'OggS') return 'ogg';
  if (ascii(4, 8) === 'ftyp') return 'mov';
  if (head[0] === 0xff && (head[1] & 0xf6) === 0xf0) return 'aac';
  if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return 'mp3';
  return null;
}

const input = (path: string, format: string) => ['-protocol_whitelist', 'file', '-f', format, '-i', path];

export async function probeDuration(path: string, format: string): Promise<number> {
  let stdout: string;
  try {
    ({ stdout } = await run(
      'ffprobe',
      [
        '-v', 'error',
        '-protocol_whitelist', 'file',
        '-f', format,
        '-show_entries', 'format=duration:stream=codec_type',
        '-of', 'json',
        path,
      ],
      { timeout: TIMEOUT_MS },
    ));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('ffprobe is not installed');
    throw new InvalidAudio('The file could not be read as audio');
  }
  const info = JSON.parse(stdout) as { streams?: { codec_type: string }[]; format?: { duration?: string } };
  const seconds = Number(info.format?.duration);
  if (!info.streams?.some((s) => s.codec_type === 'audio') || !(seconds > 0)) {
    throw new InvalidAudio('The file has no audio');
  }
  if (seconds > MAX_DURATION_SECONDS) throw new InvalidAudio('Tracks can be at most 20 minutes long');
  return seconds;
}

/** Integrated loudness in LUFS, or null for silence. */
export async function measureLoudness(path: string, format: string): Promise<number | null> {
  const { stderr } = await run(
    'ffmpeg',
    ['-hide_banner', '-nostats', ...input(path, format), '-map', '0:a:0', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'],
    { timeout: TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 },
  );
  const value = Number(/"input_i"\s*:\s*"([^"]+)"/.exec(stderr)?.[1]);
  return Number.isFinite(value) ? value : null;
}

/** Writes outDir/index.m3u8, init.mp4 and 6-second fragmented MP4 segments. */
export async function toHls(path: string, format: string, bitrate: number, outDir: string) {
  await run(
    'ffmpeg',
    [
      '-v', 'error',
      ...input(path, format),
      '-map', '0:a:0',
      '-c:a', 'aac', '-b:a', `${bitrate}k`, '-ac', '2', '-ar', '44100',
      '-f', 'hls',
      '-hls_time', '6',
      '-hls_playlist_type', 'vod',
      '-hls_segment_type', 'fmp4',
      '-hls_fmp4_init_filename', 'init.mp4',
      '-hls_segment_filename', `${outDir}/seg_%03d.m4s`,
      `${outDir}/index.m3u8`,
    ],
    { timeout: TIMEOUT_MS },
  );
}

export function masterPlaylist(bitrates: number[]): string {
  const variants = bitrates.flatMap((k) => [
    `#EXT-X-STREAM-INF:BANDWIDTH=${k * 1100},CODECS="mp4a.40.2"`,
    `${k}/index.m3u8`,
  ]);
  return ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-INDEPENDENT-SEGMENTS', ...variants, ''].join('\n');
}
