import { Waves } from 'lucide-react'
import { Link } from 'react-router-dom'

export function Brand() {
  return (
    <Link className="brand" to="/">
      <span className="brand-icon"><Waves size={19} aria-hidden="true" /></span>
      Shark Tank <span>Arena</span>
    </Link>
  )
}
