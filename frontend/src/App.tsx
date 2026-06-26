import { useMemo, useState } from 'react'
import './App.css'

type Citation = {
  document: string
  section: string
}

type ChatResponse = {
  answer: string
  citations: Citation[]
  confidence: number
  access_scope: string
}

type DocumentItem = {
  id: number
  title: string
  department: string
  doc_type: string
  sensitivity: string
  owner: string
  allowed_roles: string[]
}

type Message = {
  id: number
  sender: 'user' | 'assistant'
  text: string
  citations?: Citation[]
  confidence?: number
  status?: 'ok' | 'blocked'
}

type AnswerView = {
  answer: string
  supportingDetails: string[]
}

type DemoUser = {
  name: string
  username: string
  password: string
  role: string
  module: string
  description: string
}

const demoUsers: DemoUser[] = [
  {
    name: 'Employee',
    username: 'alice',
    password: 'alice123',
    role: 'employee',
    module: 'policy',
    description: 'Can ask general company policy and employee handbook questions.',
  },
  {
    name: 'Manager',
    username: 'bob',
    password: 'bob123',
    role: 'manager',
    module: 'manager',
    description: 'Can access manager approval playbook and employee policy.',
  },
  {
    name: 'HR Team',
    username: 'hr_admin',
    password: 'hr123',
    role: 'hr',
    module: 'hr',
    description: 'Can answer leave, attendance, and confidential HR case questions.',
  },
  {
    name: 'IT Team',
    username: 'it_admin',
    password: 'it123',
    role: 'it',
    module: 'it',
    description: 'Can access IT security and access policy.',
  },
  {
    name: 'Admin',
    username: 'super_admin',
    password: 'admin123',
    role: 'admin',
    module: 'policy',
    description: 'Can see all modules and all seeded knowledge documents.',
  },
]

const modules = [
  { id: 'policy', label: 'Company Policy' },
  { id: 'hr', label: 'HR' },
  { id: 'it', label: 'IT' },
  { id: 'manager', label: 'Manager' },
]

const starterQuestions: Record<string, string[]> = {
  policy: [
    'What are the company office hours?',
    'How many leave days do employees get?',
    'Who approves policy exceptions?',
  ],
  hr: [
    'When is a medical certificate required?',
    'How should HR handle confidential cases?',
    'What happens after 3 days of unapproved absence?',
  ],
  it: [
    'What is the minimum password length?',
    'When is VPN access approved?',
    'How quickly should lost laptops be reported?',
  ],
  manager: [
    'How fast should managers review leave?',
    'When should a manager escalate leave to HR?',
    'What should managers document monthly?',
  ],
}

const parseAnswer = (text: string): AnswerView | null => {
  if (!text.startsWith('Answer:')) return null

  const supportingMarker = '\n\nSupporting policy details:\n'
  const [answerBlock, rest = ''] = text.split(supportingMarker)

  return {
    answer: answerBlock.replace('Answer:', '').trim(),
    supportingDetails: rest
      .split('\n')
      .map((line) => line.replace(/^- /, '').trim())
      .filter(Boolean),
  }
}

const evidenceLabel = (confidence?: number) => {
  if (typeof confidence !== 'number') return ''
  if (confidence >= 0.75) return 'Strong evidence match'
  if (confidence >= 0.5) return 'Good evidence match'
  return 'Weak evidence match'
}

function App() {
  const [selectedUser, setSelectedUser] = useState(demoUsers[0])
  const [username, setUsername] = useState(demoUsers[0].username)
  const [password, setPassword] = useState(demoUsers[0].password)
  const [moduleName, setModuleName] = useState(demoUsers[0].module)
  const [token, setToken] = useState('')
  const [role, setRole] = useState('')
  const [question, setQuestion] = useState(starterQuestions.policy[0])
  const [messages, setMessages] = useState<Message[]>([])
  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [status, setStatus] = useState('Choose a demo user and sign in.')
  const [isLoggingIn, setIsLoggingIn] = useState(false)
  const [isAsking, setIsAsking] = useState(false)
  const [isLoadingDocs, setIsLoadingDocs] = useState(false)

  const availableQuestions = useMemo(() => starterQuestions[moduleName] || [], [moduleName])

  const chooseUser = (user: DemoUser) => {
    setSelectedUser(user)
    setUsername(user.username)
    setPassword(user.password)
    setModuleName(user.module)
    setQuestion(starterQuestions[user.module][0])
    setToken('')
    setRole('')
    setDocuments([])
    setMessages([])
    setStatus(`${user.name} selected. Sign in to test role-based RAG.`)
  }

  const switchUser = () => {
    setToken('')
    setRole('')
    setDocuments([])
    setMessages([])
    setStatus('Choose a demo user and sign in.')
  }

  const login = async () => {
    setIsLoggingIn(true)
    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })

      if (!response.ok) {
        setStatus('Login failed. Check username and password.')
        return
      }

      const data = await response.json()
      setToken(data.access_token)
      setRole(data.role)
      setStatus(`Signed in as ${username} (${data.role}). Ask a question now.`)
      setMessages([
        {
          id: 1,
          sender: 'assistant',
          text: `Hello ${selectedUser.name}. I will answer only from documents your role can access.`,
        },
      ])
      await loadDocuments(data.access_token)
    } catch {
      setStatus('Backend is not reachable. Please check the API server.')
    } finally {
      setIsLoggingIn(false)
    }
  }

  const loadDocuments = async (authToken = token) => {
    if (!authToken) return
    setIsLoadingDocs(true)
    try {
      const response = await fetch('/api/v1/documents', {
        headers: { Authorization: `Bearer ${authToken}` },
      })
      if (response.ok) {
        const data = await response.json()
        setDocuments(data.documents || [])
      }
    } finally {
      setIsLoadingDocs(false)
    }
  }

  const askQuestion = async () => {
    if (!token) {
      setStatus('Please sign in first.')
      return
    }
    const cleanQuestion = question.trim()
    if (!cleanQuestion) return

    const userMessage: Message = {
      id: messages.length + 1,
      sender: 'user',
      text: cleanQuestion,
    }
    setMessages((current) => [...current, userMessage])
    setQuestion('')
    setIsAsking(true)
    setStatus('Searching authorized company documents...')

    try {
      const response = await fetch('/api/v1/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ module: moduleName, question: cleanQuestion }),
      })

      if (!response.ok) {
        const error = await response.json()
        setMessages((current) => [
          ...current,
          {
            id: current.length + 1,
            sender: 'assistant',
            text: error.detail || 'This request is not allowed for the current role.',
            status: 'blocked',
          },
        ])
        setStatus('Role or security guardrail blocked the request.')
        return
      }

      const data = (await response.json()) as ChatResponse
      setMessages((current) => [
        ...current,
        {
          id: current.length + 1,
          sender: 'assistant',
          text: data.answer,
          citations: data.citations,
          confidence: data.confidence,
          status: 'ok',
        },
      ])
      setStatus(`Answered from ${data.access_scope}.`)
    } catch {
      setStatus('Unable to ask the assistant. Please check the backend.')
    } finally {
      setIsAsking(false)
    }
  }

  return (
    <div className="appShell">
      <header className="header">
        <div>
          <p className="eyebrow">Company RAG Assistant</p>
          <h1>Ask company policy questions with role-based answers</h1>
          <p className="subtitle">
            Demo data is already stored in the local knowledge base for employees, managers, HR, IT, and admins.
          </p>
        </div>
        <div className={token ? 'sessionBadge active' : 'sessionBadge'}>
          {token ? `Signed in: ${role}` : 'Not signed in'}
        </div>
      </header>

      <main className="mainGrid">
        <section className="card userCard">
          <div className="cardTitle">
            <span>Step 1</span>
            <h2>Choose user role</h2>
          </div>

          <div className="roleList">
            {demoUsers.map((user) => (
              <button
                key={user.username}
                className={selectedUser.username === user.username ? 'roleButton selected' : 'roleButton'}
                onClick={() => chooseUser(user)}
              >
                <strong>{user.name}</strong>
                <span>{user.description}</span>
              </button>
            ))}
          </div>

          {token ? (
            <div className="sessionBox">
              <span className="sessionLabel">Signed in</span>
              <strong>{selectedUser.name}</strong>
              <p>{username} / {role}</p>
              <button className="secondaryButton fullButton" onClick={switchUser}>
                Switch user
              </button>
            </div>
          ) : (
            <div className="loginBox">
              <label>Username</label>
              <input value={username} onChange={(event) => setUsername(event.target.value)} />
              <label>Password</label>
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
              <button className="primaryButton" onClick={login} disabled={isLoggingIn}>
                {isLoggingIn ? 'Signing in...' : 'Sign in'}
              </button>
            </div>
          )}
        </section>

        <section className="card chatCard">
          <div className="cardTitle rowTitle">
            <div>
              <span>Step 2</span>
              <h2>Ask the chatbot</h2>
            </div>
            <select value={moduleName} onChange={(event) => setModuleName(event.target.value)}>
              {modules.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </div>

          <div className="questionChips">
            {availableQuestions.map((item) => (
              <button key={item} onClick={() => setQuestion(item)}>{item}</button>
            ))}
          </div>

          <div className="chatWindow">
            {messages.map((message) => {
              const parsed = message.sender === 'assistant' ? parseAnswer(message.text) : null
              return (
                    <article
                      key={message.id}
                      className={message.sender === 'user' ? 'message mine' : `message ${message.status === 'blocked' ? 'blocked' : ''}`}
                    >
                      <div className="messageLabel">
                        <strong>{message.sender === 'user' ? 'You' : 'Company Assistant'}</strong>
                        {message.confidence ? (
                          <span>{evidenceLabel(message.confidence)} - {Math.round(message.confidence * 100)}%</span>
                        ) : null}
                      </div>

                      {parsed ? (
                        <div className="answerCard">
                          <section className="answerSection primaryAnswer">
                            <span>Answer</span>
                            <p>{parsed.answer}</p>
                          </section>

                          {parsed.supportingDetails.length ? (
                            <section className="answerSection">
                              <span>Supporting policy details</span>
                              <ul>
                                {parsed.supportingDetails.map((detail) => (
                                  <li key={detail}>{detail}</li>
                                ))}
                              </ul>
                            </section>
                          ) : null}

                        </div>
                      ) : (
                        <p>{message.text}</p>
                      )}
                    </article>
              )
            })}
            {!messages.length ? (
              <div className="emptyChat">
                Sign in and ask a question. The answer will come from authorized RAG documents only.
              </div>
            ) : null}
          </div>

          <div className="askBox">
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  if (!isAsking) {
                    void askQuestion()
                  }
                }
              }}
              placeholder="Type your question here..."
            />
            <button className="primaryButton" onClick={askQuestion} disabled={isAsking}>
              {isAsking ? 'Searching...' : 'Ask'}
            </button>
          </div>
          <p className="statusLine">{status}</p>
        </section>

        <aside className="card dataCard">
          <div className="cardTitle rowTitle">
            <div>
              <span>Step 3</span>
              <h2>See available data</h2>
            </div>
            <button className="secondaryButton" onClick={() => loadDocuments()} disabled={isLoadingDocs || !token}>
              Refresh
            </button>
          </div>

          <div className="ruleBox">
            <strong>Role-based rule</strong>
            <p>
              The chatbot first checks your login role, then retrieves only documents allowed for that role and selected module.
            </p>
          </div>

          <div className="trustBox">
            <strong>How to trust an answer</strong>
            <ol>
              <li>Use answers only when they match the company policy data available to your role.</li>
              <li>Use the evidence match as a retrieval-strength signal, not a truth guarantee.</li>
              <li>If the answer is weak or unclear, ask HR, IT, or admin to verify the source document.</li>
            </ol>
          </div>

          <div className="documentList">
            {documents.map((doc) => (
              <article key={doc.id} className="documentItem">
                <strong>{doc.title}</strong>
                <span>{doc.department} - {doc.doc_type}</span>
                <small>Allowed: {doc.allowed_roles.join(', ')}</small>
              </article>
            ))}
            {!documents.length ? (
              <p className="muted">Sign in to view documents visible to the selected role.</p>
            ) : null}
          </div>

        </aside>
      </main>
    </div>
  )
}

export default App
