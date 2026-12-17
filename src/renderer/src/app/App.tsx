import { useEffect, useState } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { Dashboard } from '@renderer/pages/Dashboard'
import { ExamPage } from '@renderer/pages/ExamPage'
import { SettingsPage } from '@renderer/pages/SettingsPage'
import { StatsPage } from '@renderer/pages/StatsPage'
import { TaskPage } from '@renderer/pages/TaskPage'
import { useSettings } from '@renderer/state/settings'
import type { UpdateStatus } from '@shared/ipc'

export default function App(): React.JSX.Element {
  const load = useSettings((s) => s.load)
  const [version, setVersion] = useState('')
  const [readyUpdate, setReadyUpdate] = useState<string | null>(null)

  useEffect(() => {
    void load()
    void window.vectormind?.getAppInfo().then((info) => setVersion(info.version))
  }, [load])

  // A background check may download an update while the user practises; offer
  // the restart in the sidebar instead of interrupting them.
  useEffect(() => {
    const bridge = window.vectormind
    if (!bridge) return
    const onStatus = (s: UpdateStatus): void => {
      if (s.phase === 'downloaded') setReadyUpdate(s.version)
    }
    void bridge.getUpdateStatus().then(onStatus)
    return bridge.onUpdateStatus(onStatus)
  }, [])

  return (
    <div className="app-shell">
      <nav className="sidebar">
        <div className="brand">VECTORMIND</div>
        <NavLink to="/" end>
          Dashboard
        </NavLink>
        <NavLink to="/exam">Exam simulation</NavLink>
        <NavLink to="/stats">Statistics</NavLink>
        <NavLink to="/settings">Settings</NavLink>
        <div className="spacer" />
        {readyUpdate && (
          <button
            type="button"
            className="btn primary update-ready"
            title="Installs the downloaded update and restarts VectorMind"
            onClick={() => void window.vectormind?.installUpdate()}
          >
            Update {readyUpdate} ready — restart
          </button>
        )}
        {version && <div className="version">v{version}</div>}
      </nav>
      <main className="content">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/task/:taskId" element={<TaskPage />} />
          <Route path="/exam" element={<ExamPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  )
}
