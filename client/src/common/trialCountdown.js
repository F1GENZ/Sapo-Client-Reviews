export const DEFAULT_TRIAL_DAYS = 7;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

const pad2 = (value) => String(Math.max(0, Math.floor(value))).padStart(2, "0");

export const resolveTrialState = (shopInfo, nowMs = Date.now()) => {
  const isPaid = shopInfo?.rawPlan === "paid" || shopInfo?.billingStatus === "active";
  const rawTrialDays = Number(shopInfo?.trialDays ?? DEFAULT_TRIAL_DAYS);
  const trialDays = Number.isFinite(rawTrialDays) && rawTrialDays >= 0 ? Math.floor(rawTrialDays) : DEFAULT_TRIAL_DAYS;

  const explicitEndsAtMs = shopInfo?.trialEndsAt ? Date.parse(shopInfo.trialEndsAt) : NaN;
  const installedAtMs = shopInfo?.installedAt ? Date.parse(shopInfo.installedAt) : NaN;
  const trialEndsAtMs = Number.isFinite(explicitEndsAtMs)
    ? explicitEndsAtMs
    : trialDays > 0 && Number.isFinite(installedAtMs)
      ? installedAtMs + trialDays * DAY_MS
      : null;

  const hasTrialWindow = !isPaid && trialDays > 0 && trialEndsAtMs !== null;
  const remainingMs = hasTrialWindow ? Math.max(0, trialEndsAtMs - nowMs) : 0;
  const isExpired = hasTrialWindow && (remainingMs <= 0 || Boolean(shopInfo?.trialExpired && trialEndsAtMs <= nowMs));
  const isActiveTrial = hasTrialWindow && !isExpired;
  const isUrgent = isActiveTrial && remainingMs <= 2 * DAY_MS;

  return {
    isPaid,
    trialDays,
    trialEndsAt: trialEndsAtMs !== null ? new Date(trialEndsAtMs).toISOString() : null,
    trialEndsAtMs,
    remainingMs,
    hasTrialWindow,
    isActiveTrial,
    isExpired,
    isUrgent,
  };
};

export const formatCountdownLong = (remainingMs) => {
  const safe = Math.max(0, Number(remainingMs || 0));
  const totalSeconds = Math.floor(safe / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days} ngày ${pad2(hours)} giờ ${pad2(minutes)} phút ${pad2(seconds)} giây`;
  }
  return `${pad2(hours)} giờ ${pad2(minutes)} phút ${pad2(seconds)} giây`;
};

export const formatCountdownCompact = (remainingMs) => {
  const safe = Math.max(0, Number(remainingMs || 0));
  const totalSeconds = Math.floor(safe / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `Còn ${days} ngày ${hours} giờ`;
  }
  return `Còn ${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
};

export const formatTrialDateTime = (value) => {
  if (!value) return "Chưa ghi nhận";
  const parsed = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(parsed)) return "Chưa ghi nhận";
  return new Date(parsed).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const buildSapoAppsBillingUrl = (storeDomain) =>
  storeDomain ? `https://${storeDomain}/admin/apps` : "";

export const getCountdownTickMs = (trialState) => {
  if (!trialState?.isActiveTrial) return 0;
  return trialState.remainingMs <= DAY_MS ? 1_000 : 1_000;
};

export { DAY_MS, HOUR_MS, MINUTE_MS };
