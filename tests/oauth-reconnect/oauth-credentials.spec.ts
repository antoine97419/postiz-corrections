import {
  mergeReconnectedAuth,
  nonEmptyRefreshTokenUpdate,
  logSanitizedProviderError,
  sanitizeProviderError,
} from '../../libraries/nestjs-libraries/src/integrations/oauth-credentials';
import type { AuthTokenDetails } from '../../libraries/nestjs-libraries/src/integrations/social/social.integrations.interface';

describe('OAuth reconnect credentials', () => {
  it('keeps the refresh token and expiration returned by authenticate', () => {
    const authenticated: AuthTokenDetails = {
      id: 'channel-id',
      name: 'Channel',
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
      expiresIn: 3600,
      username: 'channel',
    };
    const reconnected = {
      id: 'channel-id',
      name: 'Verified Channel',
      accessToken: 'verified-access-token',
      username: 'verified-channel',
    };

    expect(mergeReconnectedAuth(authenticated, reconnected)).toEqual({
      ...reconnected,
      refreshToken: 'new-refresh-token',
      expiresIn: 3600,
    });
  });

  it('does not create an update that could erase a stored refresh token', () => {
    const existing = { refreshToken: 'EXISTING_TOKEN' };

    expect({ ...existing, ...nonEmptyRefreshTokenUpdate('') }).toEqual(
      existing
    );
    expect(nonEmptyRefreshTokenUpdate(undefined)).toEqual({});
    expect(nonEmptyRefreshTokenUpdate(null)).toEqual({});
  });

  it('persists a non-empty refresh token', () => {
    const existing = { refreshToken: 'OLD' };

    expect({ ...existing, ...nonEmptyRefreshTokenUpdate('NEW') }).toEqual({
      refreshToken: 'NEW',
    });
  });

  it('preserves a realistic one-hour expiration from authenticate', () => {
    const result = mergeReconnectedAuth(
      {
        id: 'channel-id',
        name: 'Channel',
        accessToken: 'new-access-token',
        refreshToken: 'new-refresh-token',
        expiresIn: 3600,
        username: 'channel',
      },
      {
        id: 'channel-id',
        name: 'Verified Channel',
        accessToken: 'verified-access-token',
        username: 'verified-channel',
      }
    );

    expect(result.expiresIn).toBe(3600);
    expect(result.expiresIn).toBeLessThan(24 * 60 * 60);
  });

  it('keeps provider errors diagnosable without exposing credentials', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation();
    const secrets = {
      access: `access_${'A'.repeat(80)}`,
      refresh: `refresh_${'R'.repeat(80)}`,
      client: `client_${'C'.repeat(80)}`,
    };
    const sanitized = sanitizeProviderError({
      name: 'OAuthError',
      code: 'oauth_refresh_failed',
      message: `invalid_grant access_token=${secrets.access}`,
      response: {
        status: 400,
        data: {
          error: 'invalid_grant',
          error_subtype: 'invalid_rapt',
          error_description: `refresh_token=${secrets.refresh} client_secret=${secrets.client}`,
          access_token: secrets.access,
          refresh_token: secrets.refresh,
        },
        headers: { authorization: `Bearer ${secrets.access}` },
      },
    });
    const serialized = JSON.stringify(sanitized);

    expect(sanitized).toMatchObject({
      code: 'oauth_refresh_failed',
      type: 'invalid_grant',
      status: 400,
      cause: 'invalid_rapt',
    });
    expect(serialized).toContain('[REDACTED]');
    expect(serialized).not.toContain(secrets.access);
    expect(serialized).not.toContain(secrets.refresh);
    expect(serialized).not.toContain(secrets.client);
    expect(serialized).not.toContain('authorization');

    logSanitizedProviderError(
      'Could not refresh youtube integration integration-id',
      {
        response: {
          status: 400,
          data: {
            error: 'invalid_grant',
            error_description: `refresh_token=${secrets.refresh}`,
          },
        },
      }
    );
    expect(consoleError).toHaveBeenCalledWith(
      'Could not refresh youtube integration integration-id',
      expect.objectContaining({
        type: 'invalid_grant',
        status: 400,
      })
    );
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(
      secrets.refresh
    );
    consoleError.mockRestore();
  });
});
