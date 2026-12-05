import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, setToken, getToken, errorText } from './api.js';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

const PERIOD_KEY = 'concillia.period';
const ENTITY_KEY = 'concillia.entity';

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [meta, setMeta] = useState(null);
  const [booting, setBooting] = useState(true);
  const [periodId, setPeriodIdState] = useState(() => Number(localStorage.getItem(PERIOD_KEY)) || null);
  const [entityId, setEntityIdState] = useState(() => localStorage.getItem(ENTITY_KEY) || '');
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);

  const setPeriodId = (id) => {
    setPeriodIdState(Number(id));
    localStorage.setItem(PERIOD_KEY, String(id));
  };
  const setEntityId = (id) => {
    setEntityIdState(String(id || ''));
    localStorage.setItem(ENTITY_KEY, String(id || ''));
  };

  const loadMeta = useCallback(async () => {
    const m = await api.get('/meta');
    setMeta(m);
    setPeriodIdState((cur) => {
      if (cur && m.periods.some((p) => p.id === cur)) return cur;
      const pick = (m.periods.find((p) => p.status === 'open') || m.periods[0])?.id || null;
      if (pick) localStorage.setItem(PERIOD_KEY, String(pick));
      return pick;
    });
    setEntityIdState((cur) => (cur && !m.entities.some((e) => String(e.id) === String(cur)) ? '' : cur));
    return m;
  }, []);

  useEffect(() => {
    (async () => {
      if (getToken()) {
        try {
          const { user: u } = await api.get('/auth/me');
          setUser(u);
          await loadMeta();
        } catch {
          setToken(null);
        }
      }
      setBooting(false);
    })();
    const onLogout = () => {
      setUser(null);
      setMeta(null);
    };
    window.addEventListener('concillia:logout', onLogout);
    return () => window.removeEventListener('concillia:logout', onLogout);
  }, [loadMeta]);

  const login = async (email, password) => {
    const { token, user: u } = await api.post('/auth/login', { email, password });
    setToken(token);
    await loadMeta();
    setUser(u);
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* session may already be gone */
    }
    setToken(null);
    setUser(null);
    setMeta(null);
  };

  const toast = useCallback((message, kind = 'success') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500);
  }, []);

  const value = useMemo(() => {
    const period = meta?.periods.find((p) => p.id === periodId) || null;
    const userMap = new Map((meta?.users || []).map((u) => [u.id, u]));
    const entityMap = new Map((meta?.entities || []).map((e) => [e.id, e]));
    return {
      user,
      meta,
      booting,
      period,
      periodId,
      setPeriodId,
      entityId,
      setEntityId,
      login,
      logout,
      loadMeta,
      toast,
      toasts,
      dismissToast: (id) => setToasts((t) => t.filter((x) => x.id !== id)),
      can: (cap) => !!user?.caps?.includes(cap),
      userName: (id) => userMap.get(id)?.name || '—',
      entity: (id) => entityMap.get(Number(id)),
      currencyOf: (entityIdArg) => entityMap.get(Number(entityIdArg))?.currency || 'USD',
      periodLocked: period?.status === 'locked',
      errorText,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, meta, booting, periodId, entityId, toasts, toast, loadMeta]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
