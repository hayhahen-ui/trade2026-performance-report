// Siteglade storage UI — the drop-in <FileUpload> + <UploadedImage>.
//
// EDITABLE scaffolding — restyle it to your brand (edit the `.sg-upload*` styles in
// your global stylesheet, or override their CSS variables, or rework the markup).
// The only thing you must keep is the calls into the LOCKED `storage` /
// `useUpload` helpers — those enforce per-user/per-site isolation server-side.
//
// Minimal usage (attach an image to a record):
//   import { FileUpload, UploadedImage } from '@/siteglade-ui';
//
//   // 1. let the user pick + upload, then save the returned path on your record:
//   <FileUpload entity="posts" accept="image/*" onUploaded={(path) => create({ image: path })} />
//
//   // 2. render it later from the stored path (resolves a fresh signed URL):
//   <UploadedImage path={post.image} alt={post.title} />
//
// Store the returned `path` (NOT a signed URL — those expire) on your record.

import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type ReactNode,
} from 'react';
import { storage } from '@/lib/siteglade/storage';
import { useUpload } from './useUpload';

export interface FileUploadProps {
	/** Logical area / entity these files attach to (groups the path). */
	entity?: string;
	/** Who in THIS site can read the file. Default 'owner' (private to the user). */
	visibility?: 'owner' | 'public';
	/** Native file-input accept filter, e.g. "image/*" or ".pdf,image/png". */
	accept?: string;
	/** Called with the stored PATH after a successful upload — persist it. */
	onUploaded?: (path: string, result: { path: string; signedUrl: string }) => void;
	/** Called when an upload fails. */
	onError?: (error: Error) => void;
	/** Button / dropzone label. */
	label?: string;
	/** Extra class on the root so you can scope brand overrides. */
	className?: string;
	/** Render an inline preview thumbnail of the last uploaded image. Default true. */
	preview?: boolean;
}

export function FileUpload({
	entity,
	visibility,
	accept,
	onUploaded,
	onError,
	label = 'Upload a file',
	className,
	preview = true,
}: FileUploadProps) {
	const { upload, uploading, error } = useUpload({ entity, visibility });
	const inputRef = useRef<HTMLInputElement | null>(null);
	const [dragging, setDragging] = useState(false);
	const [lastUrl, setLastUrl] = useState<string | null>(null);
	const [lastType, setLastType] = useState<string>('');

	const handleFile = useCallback(
		async (file: File) => {
			try {
				const result = await upload(file);
				if (preview && file.type.startsWith('image/')) {
					setLastUrl(result.signedUrl);
					setLastType(file.type);
				}
				onUploaded?.(result.path, result);
			} catch (err) {
				onError?.(err instanceof Error ? err : new Error(String(err)));
			}
		},
		[upload, onUploaded, onError, preview],
	);

	const onInputChange = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const file = e.target.files?.[0];
			if (file) void handleFile(file);
			// Reset so selecting the same file again re-fires change.
			e.target.value = '';
		},
		[handleFile],
	);

	const onDrop = useCallback(
		(e: React.DragEvent) => {
			e.preventDefault();
			setDragging(false);
			const file = e.dataTransfer.files?.[0];
			if (file) void handleFile(file);
		},
		[handleFile],
	);

	return (
		<div className={className ? `sg-upload ${className}` : 'sg-upload'}>
			<button
				type="button"
				className={
					dragging ? 'sg-upload__drop sg-upload__drop--active' : 'sg-upload__drop'
				}
				onClick={() => inputRef.current?.click()}
				onDragOver={(e) => {
					e.preventDefault();
					setDragging(true);
				}}
				onDragLeave={() => setDragging(false)}
				onDrop={onDrop}
				disabled={uploading}
				aria-busy={uploading}
			>
				{uploading ? 'Uploading…' : label}
			</button>
			<input
				ref={inputRef}
				className="sg-upload__input"
				type="file"
				accept={accept}
				onChange={onInputChange}
				hidden
			/>
			{preview && lastUrl && lastType.startsWith('image/') && (
				<img className="sg-upload__preview" src={lastUrl} alt="" />
			)}
			{error && (
				<p role="alert" aria-live="assertive" className="sg-upload__error">
					{error.message}
				</p>
			)}
		</div>
	);
}

export interface UploadedImageProps {
	/** The stored object path (what FileUpload's onUploaded gave you). */
	path: string | null | undefined;
	/** Alt text. */
	alt?: string;
	/** Extra class on the <img>. */
	className?: string;
	/** Signed-URL lifetime (seconds). The component re-mints before it expires. */
	expiresInSec?: number;
	/** Shown while resolving / when there is no path. */
	fallback?: ReactNode;
}

/**
 * Render an image from a stored storage path by resolving a fresh SIGNED URL
 * (private bucket → no public URL). Re-resolves before the URL expires so a
 * long-lived page never shows a broken image. EDITABLE — restyle freely.
 */
export function UploadedImage({
	path,
	alt = '',
	className,
	expiresInSec = 3600,
	fallback = null,
}: UploadedImageProps) {
	const [url, setUrl] = useState<string | null>(null);

	useEffect(() => {
		let active = true;
		let timer: ReturnType<typeof setTimeout> | undefined;
		if (!path) {
			setUrl(null);
			return;
		}
		const resolve = async () => {
			try {
				const signed = await storage.signedUrl(path, expiresInSec);
				if (!active) return;
				setUrl(signed);
				// Re-mint a little before expiry so the <img> never goes stale.
				const refreshMs = Math.max(30_000, (expiresInSec - 60) * 1000);
				timer = setTimeout(() => void resolve(), refreshMs);
			} catch {
				if (active) setUrl(null);
			}
		};
		void resolve();
		return () => {
			active = false;
			if (timer) clearTimeout(timer);
		};
	}, [path, expiresInSec]);

	if (!url) return <>{fallback}</>;
	return <img className={className} src={url} alt={alt} />;
}

export default FileUpload;
