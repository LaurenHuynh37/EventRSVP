import { Link } from 'react-router'
import { Layout } from '../components/Layout'

export function NotFoundPage() {
  return (
    <Layout>
      <h1 className="title">Page not found</h1>
      <p>
        There's nothing at this address. <Link to="/">Go to your events</Link>.
      </p>
    </Layout>
  )
}
