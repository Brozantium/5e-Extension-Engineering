import OBR from "@owlbear-rodeo/sdk";

export interface OwlbearStatus {
  available: boolean;
  ready: boolean;
}

export function subscribeOwlbear(
  onStatus: (status: OwlbearStatus) => void,
): () => void {
  const available = OBR.isAvailable;
  onStatus({ available, ready: false });

  if (!available) return () => undefined;

  // The installed SDK type currently exposes onReady as void.
  OBR.onReady(() => {
    onStatus({ available: true, ready: true });
  });
  return () => undefined;
}
