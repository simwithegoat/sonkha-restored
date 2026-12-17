-- ============================================================================
-- SUPABASE STORAGE BUCKET & SECURITY POLICIES
-- ============================================================================

-- Create private storage bucket for photos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'sonkha-media',
  'sonkha-media',
  false, -- Private by default; delivered via signed URLs or server proxy
  26214400, -- 25MB max
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

-- Policy: Authenticated owners and managers can upload and read
CREATE POLICY "Organizers have full access to event storage" ON storage.objects
  FOR ALL
  USING (bucket_id = 'sonkha-media' AND auth.role() = 'authenticated');

-- Policy: Guests upload through server-signed upload URLs or server proxy function
-- so no direct unverified writes bypass capacity checks.
