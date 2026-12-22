// Siteglade storage — the useUpload() hook. EDITABLE scaffolding.
//
// A tiny reactive layer over the LOCKED storage API so a file/image-upload feature
// is near-zero code: upload + list + remove, with uploading/progress/error state,
// all scoped to the current user/site by the database (you never set owner/tenant).
//
//   const { upload, uploading, error } = useUpload({ entity: 'posts' });
//   const { path } = await upload(file);           // persist `path` on your record
//
// `storage` (src/lib/siteglade/storage.ts) is the LOCKED file API — keep these
// calls. Store the returned `path` (NOT a signed URL — those expire) and resolve a
// fresh URL at render with storage.signedUrl(path) or the <UploadedImage> component.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
	storage,
	type UploadOptions,
	type UploadResult,
	type ListItem,
} from '@/lib/siteglade/storage';

export interface UseUploadOptions {
	/** Logical area these files belong to (e.g. the entity they attach to). */
	entity?: string;
	/** Default visibility for uploads from this hook. */
	visibility?: 'owner' | 'public';
	/** Load the existing file list on mount. Default false. */
	autoList?: boolean;
}

export interface UseUploadResult {
	/** Upload a file; resolves to { path, signedUrl }. Persist `path`. */
	upload: (file: File, opts?: UploadOptions) => Promise<UploadResult>;
	/** True while an upload is in flight. */
	uploading: boolean;
	/** 0..1 progress (best-effort; jumps to 1 on completion). */
	progress: number;
	/** The last error, or null. */
	error: Error | null;
	/** YOUR files in this area (when autoList or after refresh()). */
	items: ListItem[];
	/** Re-fetch the file list. */
	refresh: () => Promise<void>;
	/** Delete a file you own by its stored path. */
	remove: (path: string) => Promise<void>;
}

export function useUpload(options: UseUploadOptions = {}): UseUploadResult {
	const [uploading, setUploading] = useState(false);
	const [progress, setProgress] = useState(0);
	const [error, setError] = useState<Error | null>(null);
	const [items, setItems] = useState<ListItem[]>([]);

	// Keep the latest options without re-creating callbacks every render.
	const optionsRef = useRef(options);
	optionsRef.current = options;

	const refresh = useCallback(async () => {
		const opts = optionsRef.current;
		try {
			const list = await storage.list({
				entity: opts.entity,
				visibility: opts.visibility,
			});
			setItems(list);
		} catch (err) {
			setError(err instanceof Error ? err : new Error(String(err)));
		}
	}, []);

	useEffect(() => {
		if (optionsRef.current.autoList) void refresh();
	}, [refresh]);

	const upload = useCallback(
		async (file: File, callOpts: UploadOptions = {}): Promise<UploadResult> => {
			const opts = optionsRef.current;
			setUploading(true);
			setProgress(0);
			setError(null);
			try {
				const result = await storage.upload(file, {
					entity: opts.entity,
					visibility: opts.visibility,
					...callOpts,
				});
				setProgress(1);
				// Reflect the new file in the list optimistically.
				setItems((prev) => [
					{ name: result.path.split('/').pop() ?? result.path, size: file.size },
					...prev,
				]);
				return result;
			} catch (err) {
				const e = err instanceof Error ? err : new Error(String(err));
				setError(e);
				throw e;
			} finally {
				setUploading(false);
			}
		},
		[],
	);

	const remove = useCallback(async (path: string) => {
		setError(null);
		try {
			await storage.remove(path);
			const tail = path.split('/').pop();
			setItems((prev) => prev.filter((it) => it.name !== tail));
		} catch (err) {
			const e = err instanceof Error ? err : new Error(String(err));
			setError(e);
			throw e;
		}
	}, []);

	return { upload, uploading, progress, error, items, refresh, remove };
}
