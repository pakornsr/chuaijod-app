import { Capacitor, registerPlugin } from '@capacitor/core';
import type { AlbumImageItem, AlbumInfo } from '../types';
import type { OcrBoundingLine } from './thaiSlipParser';

export type PhotoPermissionState = 'granted' | 'limited' | 'denied' | 'prompt';

export interface NativeSlipScanOutput {
  qrRaw: string;
  mlkitText: string;
  mlkitLines: OcrBoundingLine[];
  thaiOcrText: string;
  previewDataUrl: string;
  imageBase64?: string;
  imageWidth: number;
  imageHeight: number;
}

interface SlipAlbumNativePlugin {
  checkPermission(): Promise<{ status: PhotoPermissionState }>;
  requestPermission(): Promise<{ status: PhotoPermissionState }>;
  listAlbums(): Promise<{ albums: AlbumInfo[] }>;
  listAlbumImages(options: {
    bucketIds: string[];
    sinceTimestampSec?: number;
    limit?: number;
  }): Promise<{ images: AlbumImageItem[] }>;
  scanSlipNative(options: {
    mediaId?: string;
    base64?: string;
    runThaiOcr?: boolean;
    includeFullImage?: boolean;
  }): Promise<NativeSlipScanOutput>;
  readImageBase64(options: {
    mediaId: string;
    maxDimension?: number;
  }): Promise<{ base64: string; mimeType: string; displayName: string }>;
}

const SlipAlbum = registerPlugin<SlipAlbumNativePlugin>('SlipAlbum');

const BANK_ALBUM_REGEX =
  /(k\s*plus|kplus|kbank|kasikorn|make\s*by|make|scb|krungthai|ktb|paotang|bualuang|bangkok\s*bank|bbl|ttb|krungsri|kma|mymo|gsb|truemoney|shopeepay|line\s*bk|slip|สลิป|promptpay|screenshot|line)/i;

export function isLikelySlipAlbumName(name: string, relativePath = ''): boolean {
  return BANK_ALBUM_REGEX.test(`${name} ${relativePath}`);
}

export function isAndroidAlbumSupported(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function checkAlbumPermission(): Promise<PhotoPermissionState> {
  if (!isAndroidAlbumSupported()) return 'granted';
  const res = await SlipAlbum.checkPermission();
  return res.status;
}

export async function requestAlbumPermission(): Promise<PhotoPermissionState> {
  if (!isAndroidAlbumSupported()) return 'granted';
  const res = await SlipAlbum.requestPermission();
  return res.status;
}

export async function fetchDeviceAlbums(): Promise<AlbumInfo[]> {
  if (!isAndroidAlbumSupported()) return [];
  const res = await SlipAlbum.listAlbums();
  const list = res.albums || [];
  return list.sort((a, b) => {
    if (a.isLikelySlipAlbum !== b.isLikelySlipAlbum) return a.isLikelySlipAlbum ? -1 : 1;
    return (b.latestDateAdded || 0) - (a.latestDateAdded || 0);
  });
}

export async function fetchAlbumImages(params: {
  bucketIds: string[];
  lookbackDays: number;
  limit?: number;
}): Promise<AlbumImageItem[]> {
  if (!isAndroidAlbumSupported() || params.bucketIds.length === 0) return [];
  const sinceSec =
    params.lookbackDays > 0
      ? Math.floor(Date.now() / 1000) - params.lookbackDays * 86400
      : 0;
  const res = await SlipAlbum.listAlbumImages({
    bucketIds: params.bucketIds,
    sinceTimestampSec: sinceSec,
    limit: params.limit || 80,
  });
  return res.images || [];
}

/**
 * Runs the native 3-layer Android slip scanner (ML Kit Mini-QR + ML Kit Numbers/Lines + Bundled Native Thai Tesseract).
 * Zero CDN download, works 100% offline directly on Android hardware.
 */
export async function scanSlipOnAndroid(options: {
  mediaId?: string;
  base64?: string;
  runThaiOcr?: boolean;
  includeFullImage?: boolean;
}): Promise<NativeSlipScanOutput> {
  return SlipAlbum.scanSlipNative({
    mediaId: options.mediaId,
    base64: options.base64,
    runThaiOcr: options.runThaiOcr !== false,
    includeFullImage: Boolean(options.includeFullImage),
  });
}

export async function loadAlbumImageAsFile(item: AlbumImageItem): Promise<File> {
  if (item.file) return item.file;
  const res = await SlipAlbum.readImageBase64({
    mediaId: item.mediaId,
    maxDimension: 1600,
  });
  const byteString = atob(res.base64);
  const bytes = new Uint8Array(byteString.length);
  for (let i = 0; i < byteString.length; i++) {
    bytes[i] = byteString.charCodeAt(i);
  }
  const mime = res.mimeType || item.mimeType || 'image/jpeg';
  const name = res.displayName || item.displayName || `slip_${item.mediaId}.jpg`;
  return new File([bytes], name, { type: mime });
}

export function buildAlbumsFromWebFiles(fileList: FileList | File[]): {
  albums: AlbumInfo[];
  imagesByBucket: Record<string, AlbumImageItem[]>;
} {
  const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
  const imagesByBucket: Record<string, AlbumImageItem[]> = {};
  const metaMap = new Map<string, AlbumInfo>();

  for (const file of files) {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const parts = rel.split('/').filter(Boolean);
    const folderName = parts.length >= 2 ? parts[parts.length - 2] : 'โฟลเดอร์สลิปที่เลือก';
    const bucketId = `web_${folderName}`;

    const item: AlbumImageItem = {
      mediaId: `web_${folderName}_${file.name}_${file.size}_${file.lastModified}`,
      displayName: file.name,
      bucketId,
      bucketName: folderName,
      dateTaken: file.lastModified,
      mimeType: file.type || 'image/png',
      file,
    };

    if (!imagesByBucket[bucketId]) imagesByBucket[bucketId] = [];
    imagesByBucket[bucketId].push(item);

    const existing = metaMap.get(bucketId);
    const sec = Math.floor(file.lastModified / 1000);
    if (!existing) {
      metaMap.set(bucketId, {
        bucketId,
        name: folderName,
        relativePath: rel ? parts.slice(0, -1).join('/') : folderName,
        count: 1,
        latestDateAdded: sec,
        coverDataUrl: URL.createObjectURL(file),
        isLikelySlipAlbum: isLikelySlipAlbumName(folderName, rel),
      });
    } else {
      existing.count += 1;
      existing.latestDateAdded = Math.max(existing.latestDateAdded, sec);
    }
  }

  const albums = Array.from(metaMap.values()).sort((a, b) => {
    if (a.isLikelySlipAlbum !== b.isLikelySlipAlbum) return a.isLikelySlipAlbum ? -1 : 1;
    return b.latestDateAdded - a.latestDateAdded;
  });

  return { albums, imagesByBucket };
}
