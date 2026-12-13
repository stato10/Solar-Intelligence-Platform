import type { ApiSuccessEnvelope } from "./common";

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
}

export interface AuthRegisterRequest {
  fullName: string;
  email: string;
  password: string;
}

export interface AuthLoginRequest {
  email: string;
  password: string;
}

/**
 * Login/register responses as the browser sees them. The API also returns
 * an access token, but the /api/backend proxy moves it into an HttpOnly
 * cookie and strips it from the body.
 */
export interface AuthRegisterResponseData {
  user: AuthUser;
}

export interface AuthLoginResponseData {
  user: AuthUser;
}

export interface AuthLogoutResponseData {
  loggedOut: boolean;
}

export interface AuthMeResponseData {
  user: AuthUser;
}

export type AuthRegisterSuccessEnvelope = ApiSuccessEnvelope<AuthRegisterResponseData>;
export type AuthLoginSuccessEnvelope = ApiSuccessEnvelope<AuthLoginResponseData>;
export type AuthMeSuccessEnvelope = ApiSuccessEnvelope<AuthMeResponseData>;
