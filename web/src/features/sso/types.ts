// sso types stub
export interface SSOUser { name: string; email: string; }
export interface SSOStatusResponse { authenticated: boolean; user?: { name: string; email: string; } }
