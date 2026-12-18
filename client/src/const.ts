export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// O login é iniciado pelo backend, que redireciona para o Google.
export const getLoginUrl = () => "/api/auth/google/login";
