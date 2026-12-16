
import path from 'node:path';

const EPHEMERAL_PREFIXES = [
  '/tmp',
  '/var/tmp',
  '/var/run',
  '/run',
  '/dev/shm',
];

/**
 * Railway containers have an ephemeral filesystem unless a Volume is mounted.
 * A configured path is only durable when the operator mounts a Railway Volume
 * at that path; the application cannot prove that dashboard configuration.
 */
export function dataDirectoryStatus({ dataDir, env = process.env } = {}) {
  const rawPath = String(dataDir || '.').replace(/\\/g, '/');
  const normalizedRawPath = path.posix.normalize(rawPath);
  const resolved = path.resolve(String(dataDir || '.'));

  const isEphemeralPath = (candidate) =>
    EPHEMERAL_PREFIXES.some(
      (prefix) =>
        candidate === prefix ||
        candidate.startsWith(`${prefix}/`)
    );

  const ephemeral =
    isEphemeralPath(normalizedRawPath) ||
    isEphemeralPath(resolved.replace(/\\/g, '/'));

  const isRailway = Boolean(
    env.RAILWAY_ENVIRONMENT ||
    env.RAILWAY_PROJECT_ID ||
    env.RAILWAY_SERVICE_ID
  );

  const configured = Boolean(
    String(env.TALECLOUD_DATA_DIR || '').trim()
  );

  const needsRailwayVolume = isRailway && !configured;

  return {
    path: resolved,
    persistent: !ephemeral && !needsRailwayVolume,
    isRailway,
    configured,
    needsRailwayVolume,
  };
}
