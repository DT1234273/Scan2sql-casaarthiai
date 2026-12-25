export type SubscriptionPlanId = 'starter' | 'pro' | 'enterprise';

export type SubscriptionFeatureKey =
  | 'gstr2bReconciliation'
  | 'zohoAndBusyExports'
  | 'gstr3bAndHsnWorking'
  | 'vendorFollowUps'
  | 'multiClient'
  | 'teamRbac'
  | 'apiKeysAccess';

export type SubscriptionPaymentStatus = 'free_tier' | 'launch_offer_waived';

export interface UserSubscriptionRecord {
  id: 'current';
  ownerId: string;
  planId: SubscriptionPlanId;
  planName: string;
  status: 'active';
  billingCycle: 'monthly';
  originalPriceInr: number;
  offerPriceInr: number;
  isLaunchOffer: boolean;
  paymentStatus: SubscriptionPaymentStatus;
  subscribedAt?: string;
  updatedAt?: string;
}

export interface SubscriptionPlanSpec {
  id: SubscriptionPlanId;
  name: string;
  nameHi: string;
  shortLabel: string;
  originalPriceInr: number;
  offerPriceInr: number;
  isLaunchOffer: boolean;
  paymentStatus: SubscriptionPaymentStatus;
  maxClients: number;
  entitlements: Record<SubscriptionFeatureKey, boolean>;
  highlights: string[];
  highlightsHi: string[];
}

export const LAUNCH_OFFER_ACTIVE = true;

export const SUBSCRIPTION_PLANS: Record<SubscriptionPlanId, SubscriptionPlanSpec> = {
  starter: {
    id: 'starter',
    name: 'Starter / Trial',
    nameHi: 'Starter / Trial',
    shortLabel: 'Starter (₹0)',
    originalPriceInr: 0,
    offerPriceInr: 0,
    isLaunchOffer: false,
    paymentStatus: 'free_tier',
    maxClients: 1,
    entitlements: {
      gstr2bReconciliation: false,
      zohoAndBusyExports: false,
      gstr3bAndHsnWorking: false,
      vendorFollowUps: false,
      multiClient: false,
      teamRbac: false,
      apiKeysAccess: false,
    },
    highlights: [
      'Invoice OCR & local fallback',
      'TallyPrime XML & Excel (.xlsx) export',
      '1 GSTIN client workspace',
      'Master Sheet, Dashboard & Exact Text History',
    ],
    highlightsHi: [
      'इनवॉइस OCR और लोकल फ़ॉलबैक',
      'TallyPrime XML और Excel (.xlsx) एक्सपोर्ट',
      '1 GSTIN क्लाइंट वर्कस्पेस',
      'मास्टर शीट, डैशबोर्ड और टेक्स्ट हिस्ट्री',
    ],
  },
  pro: {
    id: 'pro',
    name: 'CA Practice Pro',
    nameHi: 'CA Practice Pro',
    shortLabel: 'Pro (Offer ₹0)',
    originalPriceInr: 1499,
    offerPriceInr: 0,
    isLaunchOffer: true,
    paymentStatus: 'launch_offer_waived',
    maxClients: 25,
    entitlements: {
      gstr2bReconciliation: true,
      zohoAndBusyExports: true,
      gstr3bAndHsnWorking: true,
      vendorFollowUps: true,
      multiClient: true,
      teamRbac: false,
      apiKeysAccess: false,
    },
    highlights: [
      'Up to 25 multi-client GSTIN workspaces',
      'GSTR-2B B2B/B2BA/CDNR/CDNRA reconciliation',
      'GSTR-3B Table 4 & HSN working paper export',
      'Vendor-wise follow-ups (WhatsApp, Email, Excel)',
      'Zoho Books CSV & Busy Excel exports',
    ],
    highlightsHi: [
      '25 तक मल्टी-क्लाइंट GSTIN वर्कस्पेस',
      'GSTR-2B B2B/B2BA/CDNR/CDNRA रिकन्सिलिएशन',
      'GSTR-3B Table 4 और HSN वर्किंग पेपर एक्सपोर्ट',
      'वेंडर फॉलो-अप सेंटर (WhatsApp, ईमेल, Excel)',
      'Zoho Books CSV और Busy Excel एक्सपोर्ट',
    ],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Firm / Enterprise',
    nameHi: 'Firm / Enterprise',
    shortLabel: 'Enterprise (Offer ₹0)',
    originalPriceInr: 3999,
    offerPriceInr: 0,
    isLaunchOffer: true,
    paymentStatus: 'launch_offer_waived',
    maxClients: 200,
    entitlements: {
      gstr2bReconciliation: true,
      zohoAndBusyExports: true,
      gstr3bAndHsnWorking: true,
      vendorFollowUps: true,
      multiClient: true,
      teamRbac: true,
      apiKeysAccess: true,
    },
    highlights: [
      'Everything in CA Practice Pro',
      'Up to 200 firm-wide multi-client workspaces',
      'Team Access RBAC (Owner/CA, Reviewer, Staff)',
      'Bill approval workflow & audit trail',
      'REST API keys (POST /api/v1/extract · 30 req/min)',
    ],
    highlightsHi: [
      'CA Practice Pro के सभी फीचर्स',
      '200 तक फर्म-स्तरीय क्लाइंट वर्कस्पेस',
      'टीम एक्सेस RBAC (Owner/CA, Reviewer, Staff)',
      'बिल अप्रूवल वर्कफ़्लो और ऑडिट ट्रेल',
      'REST API कुंजियाँ (POST /api/v1/extract · 30 req/min)',
    ],
  },
};

export const PLAN_ORDER: SubscriptionPlanId[] = ['starter', 'pro', 'enterprise'];

export const FEATURE_REQUIRED_PLAN: Record<SubscriptionFeatureKey, SubscriptionPlanId> = {
  gstr2bReconciliation: 'pro',
  zohoAndBusyExports: 'pro',
  gstr3bAndHsnWorking: 'pro',
  vendorFollowUps: 'pro',
  multiClient: 'pro',
  teamRbac: 'enterprise',
  apiKeysAccess: 'enterprise',
};

export function isValidSubscriptionPlanId(value: unknown): value is SubscriptionPlanId {
  return value === 'starter' || value === 'pro' || value === 'enterprise';
}

export function getSubscriptionPlanSpec(planId: SubscriptionPlanId): SubscriptionPlanSpec {
  return SUBSCRIPTION_PLANS[planId];
}

export function getEffectivePlanId(
  isSignedIn: boolean,
  subscription: UserSubscriptionRecord | null | undefined
): SubscriptionPlanId {
  if (!isSignedIn || !subscription || subscription.status !== 'active') {
    return 'starter';
  }
  return isValidSubscriptionPlanId(subscription.planId) ? subscription.planId : 'starter';
}

export function hasPlanEntitlement(
  planId: SubscriptionPlanId,
  feature: SubscriptionFeatureKey
): boolean {
  return SUBSCRIPTION_PLANS[planId].entitlements[feature];
}

export function canCreateAdditionalClient(
  planId: SubscriptionPlanId,
  currentClientCount: number
): boolean {
  return currentClientCount < SUBSCRIPTION_PLANS[planId].maxClients;
}

export function getPlanRank(planId: SubscriptionPlanId): number {
  return PLAN_ORDER.indexOf(planId);
}

export function isPlanSufficient(
  activePlanId: SubscriptionPlanId,
  requiredPlanId: SubscriptionPlanId
): boolean {
  return getPlanRank(activePlanId) >= getPlanRank(requiredPlanId);
}

export function formatInrPrice(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function getPlanDisplaySummary(planId: SubscriptionPlanId): string {
  const spec = SUBSCRIPTION_PLANS[planId];
  if (spec.isLaunchOffer) {
    return `${spec.name} (₹${spec.offerPriceInr} Launch Offer · Reg. ${formatInrPrice(spec.originalPriceInr)}/mo)`;
  }
  return `${spec.name} (${formatInrPrice(spec.offerPriceInr)}/mo)`;
}
