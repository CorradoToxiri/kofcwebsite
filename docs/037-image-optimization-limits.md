# kofcwebsite — Reduce Vercel image optimization usage

**Model: Sonnet.** Independent of the sign-up work.

## Why
Vercel (free Hobby plan) warned that this month we used **75% of 5,000 image transformations**. "Image cache writes" were also at ~65% of 100,000. Usage spikes on days with many deployments. If we hit the limit, new images stop being optimized until the period resets. Goal: cut transformations and cache writes substantially **without a visible drop in image quality**.

## Do
1. **Audit every `next/image` use** (public pages, admin, volunteer pages) and list them in your report: source (local `public/`, Supabase storage, uknight.org), displayed size, `sizes` attribute, whether it needs optimization.
2. **`next.config.ts` → `images`:**
   - `minimumCacheTTL`: **31 days** (2678400), so optimized versions aren't regenerated after short cache expiry. Our images rarely change; uploads get new file names or are overwritten deliberately — mention if overwriting a file with the same name would now show the old image for up to 31 days, and how the admin upload already handles names.
   - **Trim the generated widths:** `deviceSizes` and `imageSizes` reduced to what the layouts actually use (e.g. a handful of widths up to ~1920 for full-width banners), so each image produces fewer variants.
   - **One format, one quality:** keep `formats` at WebP only (no AVIF — it doubles variants), and set `qualities` to a single value (e.g. `[75]`) unless a component genuinely needs another.
3. **Correct `sizes` on every responsive image** so the browser requests a sensibly sized variant (missing or `100vw`-everywhere `sizes` generate large, numerous variants).
4. **Skip optimization where it adds nothing:** small or already-small assets (emblem/logos, icons, QR codes, small PNGs in `public/`) → `unoptimized` (served as-is from the CDN, no transformation). Same for any SVGs. Keep optimization for photos and admin-uploaded images (up to 5 MB).
5. **Automatic cache-busting for replaced images.** Admins overwrite files by name (e.g. officer photos `Head_FirstNameLastName.jpg`, upload "overwrite existing file"). With a 31-day cache that would keep showing the old picture. So whenever an admin uploads/replaces an image (officers, charities, any other admin image upload or picker selection), store a version (e.g. a timestamp column such as `image_updated_at`, or reuse an existing `updated_at` if it only changes with the image) and render the image URL with `?v=<version>` appended. A new version = new URL = fresh image everywhere (Vercel optimizer, Supabase CDN, browsers). If this needs a migration, write it as a SQL file and **stop for me to run it** before continuing.
6. Don't change layouts or how images look.

## Report
- The audit table (each image → change made).
- The config diff.
- Your estimate of the effect, and anything I should check in Vercel → Observability → Image Optimization (e.g. which source images were transformed most) to confirm.

## Verify (non-obvious only)
- `npm run build` / `tsc` / lint clean.
- On a production build (`next start`), the rendered `srcset`s list only the configured widths, and `unoptimized` images load directly from `/…` without `/_next/image`.
- Spot-check that hero/banner and officer photos are still sharp on a large screen and a phone-width viewport.

Build, verify locally, stop for review. Do NOT commit.
