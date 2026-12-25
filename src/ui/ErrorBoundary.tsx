import { Component, type ReactNode } from 'react'

/** Contient une erreur d'affichage : le reste de l'app continue, et la personne garde la main. */
export class ErrorBoundary extends Component<{ children: ReactNode; what?: string }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) { console.error('Affichage impossible', e) }
  render() {
    if (!this.state.failed) return this.props.children
    return <div className="oops" role="alert"><p><b>{this.props.what ?? 'Cette partie'} n’a pas pu s’afficher.</b> Tes données ne sont pas touchées.</p>
      <div className="row wrap"><button type="button" className="btn" onClick={() => this.setState({ failed: false })}>Réessayer</button><button type="button" className="btn" onClick={() => location.reload()}>Recharger Cardex</button></div></div>
  }
}
