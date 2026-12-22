/** Version de démonstration : données fictives en mémoire, aucun appel réseau. */
export const DEMO = import.meta.env.VITE_DEMO === '1' || new URLSearchParams(location.search).has('demo')
