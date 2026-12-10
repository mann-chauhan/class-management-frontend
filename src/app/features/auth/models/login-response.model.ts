export interface LoginResponse {
  success: boolean;
  message: string;
  data: LoginResponseData;
  errors: unknown;
}

export interface LoginResponseData {
  accessToken: string;
  refreshToken?: string;
  tokenType?: string;
}

export interface RefreshResponse {
  success: boolean;
  message: string;
  data: LoginResponseData & {
    refreshToken: string;
  };
  errors: unknown;
}
