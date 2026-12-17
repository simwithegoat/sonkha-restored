import { Router, type Request, type Response } from 'express';
import JSZip from 'jszip';
import { inMemoryStore } from '../db.ts';

export const albumRouter = Router();

// GET /api/album/:eventId/download-zip
// Memory-safe server-side ZIP archive creation
albumRouter.get('/:eventId/download-zip', async (req: Request, res: Response) => {
  const { eventId } = req.params;
  const event = inMemoryStore.events.get(eventId);

  if (!event) {
    return res.status(404).json({ error: 'Event not found' });
  }

  const accepted = Array.from(inMemoryStore.contributions.values())
    .filter(c => c.eventId === eventId && c.state === 'accepted');

  if (accepted.length === 0) {
    return res.status(400).json({ error: 'No accepted photos to download yet.' });
  }

  try {
    const zip = new JSZip();
    const folderName = `${event.name.replace(/[^a-zA-Z0-9]/g, '_')}_Sonkha_Album`;
    const folder = zip.folder(folderName) || zip;

    // Add photos
    for (let i = 0; i < accepted.length; i++) {
      const item = accepted[i];
      const media = inMemoryStore.mediaStorage.get(item.id);

      if (media && media.buffer) {
        folder.file(`${i + 1}_${item.fileName || 'photo.jpg'}`, media.buffer);
      } else {
        // Sample metadata text file if media binary not stored
        folder.file(
          `${i + 1}_moment_info.txt`,
          `Photo ID: ${item.id}\nContributor: ${item.contributorName}\nDate: ${item.acceptedAt || item.createdAt}\nCaption: ${item.caption || 'None'}`
        );
      }
    }

    // Include album summary info
    folder.file('album_info.txt', 
      `Event: ${event.name}\n` +
      `Date: ${event.eventDate}\n` +
      `Total Gathered Moments: ${accepted.length}\n` +
      `Downloaded from Sonkha — Gather every moment\n`
    );

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(folderName)}.zip"`
    );

    // Stream generation
    const zipStream = zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE' });
    zipStream.pipe(res);
  } catch (err: any) {
    console.error('ZIP generation error:', err);
    res.status(500).json({ error: 'Failed to generate album ZIP' });
  }
});

// GET /api/album/:eventId/activity-logs
albumRouter.get('/:eventId/activity-logs', (req: Request, res: Response) => {
  const logs = inMemoryStore.activityLogs
    .filter(l => l.eventId === req.params.eventId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  res.json({ logs });
});

// GET /api/album/:eventId/notifications
albumRouter.get('/:eventId/notifications', (req: Request, res: Response) => {
  const notifs = inMemoryStore.notifications
    .filter(n => n.eventId === req.params.eventId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  res.json({ notifications: notifs });
});
