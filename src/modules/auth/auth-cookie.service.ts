import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import { Env } from '../../config/env.validation';

export const REFRESH_COOKIE_NAME = 'cc_refresh';
/** The cookie is only sent to auth endpoints, never to the rest of the API. */
const REFRESH_COOKIE_PATH = '/api/auth';

@Injectable()
export class AuthCookieService {
  constructor(private readonly config: ConfigService<Env, true>) {}

  private baseOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get('COOKIE_SECURE', { infer: true }),
      sameSite: this.config.get('COOKIE_SAMESITE', { infer: true }),
      path: REFRESH_COOKIE_PATH,
    };
  }

  setRefreshToken(response: Response, token: string, expiresAt: Date): void {
    response.cookie(REFRESH_COOKIE_NAME, token, { ...this.baseOptions(), expires: expiresAt });
  }

  clearRefreshToken(response: Response): void {
    response.clearCookie(REFRESH_COOKIE_NAME, this.baseOptions());
  }
}
