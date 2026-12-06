import OBR from "@owlbear-rodeo/sdk";

export type OwlbearRole = "GM" | "PLAYER";

export interface OwlbearStatus {
  available: boolean;
  ready: boolean;
  role: OwlbearRole | null;
}

export function subscribeOwlbear(
  onStatus: (status: OwlbearStatus) => void,
): () => void {
  const available = OBR.isAvailable;
  onStatus({ available, ready: false, role: null });

  if (!available) return () => undefined;

  let disposed = false;
  let unsubscribePlayer: (() => void) | undefined;
  const publishRole = (role: OwlbearRole | null) => {
    if (!disposed) onStatus({ available: true, ready: true, role });
  };

  OBR.onReady(() => {
    if (disposed) return;
    void OBR.player.getRole()
      .then((role) => publishRole(role))
      .catch(() => publishRole(null));

    unsubscribePlayer = OBR.player.onChange((player) => {
      publishRole(player.role);
    });
  });

  return () => {
    disposed = true;
    unsubscribePlayer?.();
  };
}
