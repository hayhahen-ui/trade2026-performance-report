// Siteglade auth UI — barrel export. Import everything from one place:
//   import { SitegladeAuth, RequireAuth, AuthGate, useUser } from '@/siteglade-ui';
//
// All of these are EDITABLE scaffolding (restyle/extend freely). They are wired to
// the LOCKED helpers in src/lib/siteglade/{auth,db,client}.ts — keep those calls.

export { useUser } from './useUser';
export type { UseUserResult } from './useUser';
export { useEntity } from './useEntity';
export type { UseEntityResult } from './useEntity';
export { useUpload } from './useUpload';
export type { UseUploadOptions, UseUploadResult } from './useUpload';
export { FileUpload, UploadedImage } from './FileUpload';
export type { FileUploadProps, UploadedImageProps } from './FileUpload';
export { SitegladeAuth, AuthBrand } from './SitegladeAuth';
export type { SitegladeAuthProps } from './SitegladeAuth';
export { RequireAuth } from './RequireAuth';
export type { RequireAuthProps } from './RequireAuth';
export { AuthGate } from './AuthGate';
export type { AuthGateProps } from './AuthGate';
export { AuthCallback } from './AuthCallback';
export type { AuthCallbackProps } from './AuthCallback';
export { SetNewPassword } from './SetNewPassword';
export type { SetNewPasswordProps } from './SetNewPassword';
export { Turnstile } from './Turnstile';

// ScrollScrub is deliberately NOT re-exported here. This barrel is the BACKEND
// runtime surface (auth, db, storage) and skills/backend-auth/api-reference.md is
// its single source of truth — a test enforces that every name exported here
// appears there. ScrollScrub is a presentation component with no backend contract,
// so it is imported by its own path instead:
//   import { ScrollScrub } from '@/siteglade-ui/ScrollScrub';
