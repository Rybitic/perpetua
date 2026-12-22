import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/hanken-grotesk';
import './styles.css';
import { App } from './App';
class Guard extends Component<{ children: ReactNode }, { e: boolean }> { state = { e: false }; static getDerivedStateFromError() { return { e: true }; } render() { return this.state.e ? <main className="boot"><p>Something broke while drawing this page. Your saved data is safe.</p><button className="btn pri" onClick={() => location.reload()}>Reload</button></main> : this.props.children; } }
// Never run inside another site's frame, where clicks and typing could be hijacked.
const framed = window.top !== window.self;
createRoot(document.getElementById('root')!).render(framed && import.meta.env.PROD ? <main className="boot"><p>Open this dashboard in its own tab.</p></main> : <Guard><App /></Guard>);
