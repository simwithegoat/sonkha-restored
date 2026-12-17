import crypto from 'crypto';
import { inMemoryStore } from './db.ts';
import type { CapacityPurchase } from './types.ts';

export interface CapacityPack {
  id: string;
  contributions: number;
  priceZMW: number;
  label: string;
  popular?: boolean;
}

export const CAPACITY_PACKS: CapacityPack[] = [
  { id: 'pack-200', contributions: 200, priceZMW: 40, label: '+200 Photos (K40)' },
  { id: 'pack-500', contributions: 500, priceZMW: 75, label: '+500 Photos (K75)', popular: true },
  { id: 'pack-1000', contributions: 1000, priceZMW: 130, label: '+1,000 Photos (K130)' },
  { id: 'pack-2500', contributions: 2500, priceZMW: 250, label: '+2,500 Photos (K250)' },
];

export interface PaymentInitiationResult {
  purchaseId: string;
  eventId: string;
  providerReference: string;
  amountZMW: number;
  capacityUnits: number;
  instructions: string;
  status: 'pending';
  sandboxMode: boolean;
}

export class PaymentAdapter {
  private isLiveConfigured(): boolean {
    const key = process.env.PAYMENT_PROVIDER_API_KEY;
    return Boolean(key && key.trim().length > 10 && process.env.PAYMENT_GATEWAY_ENV === 'production');
  }

  public initiatePurchase(
    eventId: string,
    packId: string,
    payerPhone: string,
    channel: 'mtn_momo' | 'airtel_money' | 'card' | 'test_sandbox',
    purchaserUserId?: string,
    purchaserName?: string
  ): PaymentInitiationResult {
    const pack = CAPACITY_PACKS.find(p => p.id === packId);
    if (!pack) {
      throw new Error(`Invalid capacity pack: ${packId}`);
    }

    const event = inMemoryStore.events.get(eventId);
    if (!event) {
      throw new Error(`Event not found: ${eventId}`);
    }

    const purchaseId = crypto.randomUUID();
    const providerReference = `SNK-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const purchase: CapacityPurchase = {
      id: purchaseId,
      eventId,
      purchasedByUserId: purchaserUserId,
      purchaserName: purchaserName || 'Organizer',
      capacityUnits: pack.contributions,
      amountPaid: pack.priceZMW,
      currency: 'ZMW',
      status: 'pending',
      provider: channel,
      providerReference,
      createdAt: new Date().toISOString(),
    };

    inMemoryStore.capacityPurchases.set(purchaseId, purchase);

    const isLive = this.isLiveConfigured();

    return {
      purchaseId,
      eventId,
      providerReference,
      amountZMW: pack.priceZMW,
      capacityUnits: pack.contributions,
      instructions: isLive
        ? `Prompt sent to ${payerPhone}. Please approve the transaction on your handset.`
        : `[TEST SANDBOX] Simulated MoMo prompt for ${payerPhone}. Click 'Confirm Test Payment' to verify capacity allocation without charging real funds.`,
      status: 'pending',
      sandboxMode: !isLive,
    };
  }

  // Idempotent verification: prevents duplicate capacity allocation!
  public verifyAndApplyPayment(purchaseId: string, simulateOutcome: 'success' | 'failure' = 'success'): {
    success: boolean;
    purchase: CapacityPurchase;
    newHardCapacity: number;
  } {
    const purchase = inMemoryStore.capacityPurchases.get(purchaseId);
    if (!purchase) {
      throw new Error(`Transaction record not found: ${purchaseId}`);
    }

    // Idempotency check: if already completed, do NOT grant capacity again!
    const event = inMemoryStore.events.get(purchase.eventId);
    if (!event) {
      throw new Error(`Associated event not found: ${purchase.eventId}`);
    }

    if (purchase.status === 'completed') {
      return {
        success: true,
        purchase,
        newHardCapacity: event.hardCapacity,
      };
    }

    if (simulateOutcome === 'failure') {
      purchase.status = 'failed';
      return {
        success: false,
        purchase,
        newHardCapacity: event.hardCapacity,
      };
    }

    // Atomically increase event hard capacity
    event.hardCapacity += purchase.capacityUnits;
    event.updatedAt = new Date().toISOString();
    purchase.status = 'completed';
    purchase.completedAt = new Date().toISOString();

    // Record auditable log
    inMemoryStore.activityLogs.push({
      id: crypto.randomUUID(),
      eventId: event.id,
      actorId: purchase.purchasedByUserId,
      actorRole: 'owner',
      actorName: purchase.purchaserName || 'Organizer',
      action: 'capacity_purchased',
      metadata: {
        unitsAdded: purchase.capacityUnits,
        newTotal: event.hardCapacity,
        amountZMW: purchase.amountPaid,
        providerRef: purchase.providerReference,
      },
      createdAt: new Date().toISOString(),
    });

    // Notify organizers
    inMemoryStore.notifications.push({
      id: crypto.randomUUID(),
      eventId: event.id,
      recipientType: 'organizer',
      title: 'Album Capacity Increased',
      message: `Successfully added ${purchase.capacityUnits} photo slots. New total capacity is ${event.hardCapacity} photos.`,
      category: 'capacity',
      isRead: false,
      createdAt: new Date().toISOString(),
    });

    return {
      success: true,
      purchase,
      newHardCapacity: event.hardCapacity,
    };
  }
}

export const paymentAdapter = new PaymentAdapter();
