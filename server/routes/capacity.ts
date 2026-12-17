import { Router, type Request, type Response } from 'express';
import { paymentAdapter, CAPACITY_PACKS } from '../paymentAdapter.ts';
import { inMemoryStore } from '../db.ts';

export const capacityRouter = Router();

// GET capacity packs
capacityRouter.get('/packs', (req: Request, res: Response) => {
  res.json({
    packs: CAPACITY_PACKS,
    currency: 'ZMW',
    sandboxMode: true,
  });
});

// POST initiate capacity purchase
capacityRouter.post('/initiate', (req: Request, res: Response) => {
  const { eventId, packId, payerPhone, channel, purchaserUserId, purchaserName } = req.body;

  if (!eventId || !packId || !payerPhone) {
    return res.status(400).json({ error: 'eventId, packId, and payerPhone are required.' });
  }

  const event = inMemoryStore.events.get(eventId);
  if (!event) {
    return res.status(404).json({ error: 'Event not found.' });
  }

  // Check purchasing permission policy: 'owner_only' | 'all_managers' | 'owner_and_selected'
  if (event.capacityPurchasePolicy === 'owner_only' && purchaserUserId && purchaserUserId !== event.ownerId) {
    return res.status(403).json({ error: 'Only the event owner is permitted to purchase additional capacity for this event.' });
  }

  try {
    const result = paymentAdapter.initiatePurchase(
      eventId,
      packId,
      payerPhone,
      channel || 'mtn_momo',
      purchaserUserId,
      purchaserName
    );

    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to initiate purchase' });
  }
});

// POST verify and apply payment (idempotent)
capacityRouter.post('/verify', (req: Request, res: Response) => {
  const { purchaseId, simulateOutcome = 'success' } = req.body;

  if (!purchaseId) {
    return res.status(400).json({ error: 'purchaseId is required.' });
  }

  try {
    const result = paymentAdapter.verifyAndApplyPayment(purchaseId, simulateOutcome);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Payment verification failed' });
  }
});

// GET transaction history for event
capacityRouter.get('/history/:eventId', (req: Request, res: Response) => {
  const purchases = Array.from(inMemoryStore.capacityPurchases.values())
    .filter(p => p.eventId === req.params.eventId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  res.json({ purchases });
});
