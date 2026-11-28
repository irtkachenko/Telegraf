import { useStorageStore } from '@/store/useStorageStore';
import { createClient } from '@supabase/supabase-js';

// Initialize Supabase client - use the same project config
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

// Type for storage reference
export type StorageRef = { path: string; bucket: string }

// Cache for decrypted object URLs (keyed by attachment id)
const decryptedUrlCache: Map<string, { url: string; revoke: () => void }> = new Map()

/**
 * Checks if an attachment is encrypted based on its type and metadata.
 */
export function isEncryptedAttachment(item: any): boolean {
  return item.type === 'image' || item.type === 'video' || !!item.encrypted_metadata
}

/**
 * Gets a cached decrypted URL if available for the given item id.
 */
export function getCachedDecryptedUrl(itemId: string): string | undefined {
  const cached = decryptedUrlCache.get(itemId);
  return cached ? cached.url : undefined
}

/**
 * Downloads an attachment from Supabase Storage and creates an object URL for display.
 * Caches the result in memory to avoid re-downloading/re-decrypting.
 * 
 * @param ref - The storage reference with path info
 * @returns An object URL pointing to the decrypted content
 */
export async function decryptFile(ref: { path: string }): Promise<string> {
  // Check cache first
  const cacheKey = ref.path;
  if (decryptedUrlCache.has(cacheKey)) {
    const cached = decryptedUrlCache.get(cacheKey)!;
    // Revoke the old URL
    cached.revoke();
  }

  // Download the file from Supabase Storage
  const { data, error } = await supabase
    .storage
    .from('attachments')
    .download(ref.path);

  if (error) {
    console.error('[MediaGrid] Failed to download attachment', error);
    throw error;
  }

  if (!data) {
    throw new Error('No data returned from Supabase storage download');
  }

  // Create a Blob from the array buffer
  const blob = new Blob([data]);

  // Create object URL
  const objectUrl = URL.createObjectURL(blob);

  // Set up revoke function
  const revoke = () => {
    URL.revokeObjectURL(objectUrl);
    // Remove from cache
    decryptedUrlCache.delete(cacheKey);
  };

  // Store in cache
  decryptedUrlCache.set(cacheKey, { url: objectUrl, revoke });

  return objectUrl;
}

/**
 * Revokes all cached decrypted object URLs.
 * Should be called on component unmount or chat switch.
 */
export function revokeAllDecryptedUrls(): void {
  // Revoke all cached URLs
  for (const { url, revoke } of decryptedUrlCache.values()) {
    revoke();
  }
  decryptedUrlCache.clear();
}
