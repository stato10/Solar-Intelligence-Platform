export const API_ENDPOINTS = {
  auth: {
    register: "/auth/register",
    login: "/auth/login",
    logout: "/auth/logout",
    me: "/auth/me"
  },
  onboarding: {
    sites: "/sites",
    solarSystems: "/solar-systems",
    tariffs: "/tariffs",
    devices: "/devices"
  },
  dashboard: {
    aggregate: "/dashboard/aggregate",
    demoSeed: "/dashboard/demo/seed"
  },
  ai: {
    insights: "/ai/insights",
    insightsV3: "/ai/insights/v3"
  },
  integrations: {
    geolocationForward: "/integrations/providers/geolocation/forward"
  },
  notifications: {
    settings: "/notifications/settings",
    emailCode: "/notifications/email/code",
    emailConfirm: "/notifications/email/confirm"
  },
  telemetry: {
    connections: "/telemetry/connections"
  }
} as const;
