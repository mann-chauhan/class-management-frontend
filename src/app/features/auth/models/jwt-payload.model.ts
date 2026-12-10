import { UserRole } from './user-role.model';

export interface JwtPayload {
  sub: string;
  identity_version?: string;
  role: UserRole;
  iat: number;
  exp: number;
}
