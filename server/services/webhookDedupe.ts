import { claimWebhookDeliveryLocal } from "../localStore.js";

export async function claimWebhookDelivery(projectId: string, deliveryId: string, eventName: string): Promise<boolean> {
  return claimWebhookDeliveryLocal(projectId, deliveryId, eventName);
}
