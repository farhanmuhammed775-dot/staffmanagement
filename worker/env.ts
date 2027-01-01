export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  JWT_SECRET: string;
  ASSETS?: Fetcher;
}

export interface AuthUser {
  id: number;
  username: string;
  role: 'admin' | 'staff';
  full_name: string;
  staff_id: number | null;
  staff_code: string | null;
}

export type AppVariables = {
  user?: AuthUser;
};

export type AppEnv = {
  Bindings: Env;
  Variables: AppVariables;
};
