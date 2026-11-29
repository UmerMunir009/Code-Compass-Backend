import { createHash, randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { IsNull, Repository } from 'typeorm';
import { Env } from '../../config/env.validation';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { RefreshToken } from './entities/refresh-token.entity';
import {
  AccessTokenPayload,
  AuthResult,
  PublicUser,
  RefreshTokenPayload,
} from './interfaces/jwt-payloads';

const BCRYPT_ROUNDS = 12;

@Injectable()
export class AuthService {
  // Compared against when the email is unknown, so response time does not reveal which emails exist. 
  private readonly dummyHash = bcrypt.hashSync('codecompass-timing-guard', BCRYPT_ROUNDS);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService<Env, true>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResult> {
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const user = await this.usersService.create({
      name: dto.name,
      email: dto.email,
      passwordHash,
    });
    return this.issueTokens(user);
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const user = await this.usersService.findByEmailWithPassword(dto.email);
    const passwordMatches = await bcrypt.compare(dto.password, user?.passwordHash ?? this.dummyHash);

    if (!user || !passwordMatches) {
      throw new UnauthorizedException("Invalid email or password");
    }

    const safeUser = (await this.usersService.findById(user.id)) as User;
    return this.issueTokens(safeUser);
  }

  /**
   * Rotates the refresh token: the presented token is revoked and a new one is issued.
   * Presenting an already-revoked token means it was stolen or replayed, so every
   * session for that user is revoked.
   */
  async refresh(token: string | undefined): Promise<AuthResult> {
    const payload = await this.verifyRefreshToken(token);
    const record = await this.refreshTokens.findOne({ where: { id: payload.jti } });

    if (
      !record ||
      record.userId !== payload.sub ||
      record.tokenHash !== this.hashToken(token as string)
    ) {
      throw new UnauthorizedException("Your session has expired. Please sign in again.");
    }

    // Atomic: only one concurrent request can revoke a given token.
    const revoked = await this.refreshTokens.update(
      { id: record.id, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );

    if (!revoked.affected) {
      await this.revokeAllForUser(record.userId);
      throw new UnauthorizedException("Your session has expired. Please sign in again.");
    }

    const user = await this.usersService.findById(record.userId);
    if (!user) {
      throw new UnauthorizedException("Your session has expired. Please sign in again.");
    }

    return this.issueTokens(user);
  }

  /** Revokes the presented refresh token. Always succeeds so logout is idempotent. */
  async logout(token: string | undefined): Promise<void> {
    if (!token) return;

    try {
      const payload = await this.verifyRefreshToken(token);
      await this.refreshTokens.update(
        { id: payload.jti, userId: payload.sub, revokedAt: IsNull() },
        { revokedAt: new Date() },
      );
    } catch {
      // Invalid or expired token: nothing to revoke.
    }
  }

  async getProfile(userId: string): Promise<PublicUser> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new UnauthorizedException("Your session has expired. Please sign in again.");
    }
    return this.toPublicUser(user);
  }

  private async issueTokens(user: User): Promise<AuthResult> {
    const accessTtl = this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
    const refreshTtlDays = this.config.get('JWT_REFRESH_TTL_DAYS', { infer: true });
    const refreshTtlSeconds = refreshTtlDays * 24 * 60 * 60;

    const tokenId = randomUUID();
    const refreshExpiresAt = new Date(Date.now() + refreshTtlSeconds * 1000);

    const accessPayload: AccessTokenPayload = { sub: user.id, email: user.email };
    const refreshPayload: RefreshTokenPayload = { sub: user.id, jti: tokenId };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessPayload, {
        secret: this.config.get('JWT_ACCESS_SECRET', { infer: true }),
        expiresIn: accessTtl,
      }),
      this.jwtService.signAsync(refreshPayload, {
        secret: this.config.get('JWT_REFRESH_SECRET', { infer: true }),
        expiresIn: refreshTtlSeconds,
      }),
    ]);

    await this.refreshTokens.insert({
      id: tokenId,
      userId: user.id,
      tokenHash: this.hashToken(refreshToken),
      expiresAt: refreshExpiresAt,
    });

    return { accessToken, refreshToken, refreshExpiresAt, user: this.toPublicUser(user) };
  }

  private async verifyRefreshToken(token: string | undefined): Promise<RefreshTokenPayload> {
    if (!token) {
      throw new UnauthorizedException("Your session has expired. Please sign in again.");
    }

    try {
      return await this.jwtService.verifyAsync<RefreshTokenPayload>(token, {
        secret: this.config.get('JWT_REFRESH_SECRET', { infer: true }),
      });
    } catch {
      throw new UnauthorizedException("Your session has expired. Please sign in again.");
    }
  }

  private revokeAllForUser(userId: string) {
    return this.refreshTokens.update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private toPublicUser(user: User): PublicUser {
    return { id: user.id, name: user.name, email: user.email };
  }
}
