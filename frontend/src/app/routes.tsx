import friendsIcon from '../assets/icons/friendsIcon.svg'
import homeIcon from '../assets/icons/homeIcon.svg'
import settingsIcon from '../assets/icons/settingsIcon.svg'
import searchIcon from '../assets/icons/searchIcon.svg'

export type Route =
  | '/'
  | '/friends'
  | '/search'
  | '/settings'
  | '/login'
  | '/register'
  | '/privacy'
  | '/terms'
  | `/members/${number}`
  | `/messages/${number}`

type NavigationLink = {
  to: Route
  label: string
  icon: string
}

function normalizePath(path: string) {
  if (path.length > 1 && path.endsWith('/')) {
    return path.slice(0, -1)
  }

  return path
}

function isMemberPath(path: string) {
  const memberPathPattern = /^\/members\/\d+$/

  return memberPathPattern.test(path)
}

function isMessagePath(path: string) {
  return /^\/messages\/[1-9]\d*$/.test(path)
}

export function currentPath(): Route {
  const path = normalizePath(window.location.pathname)

  if (isMemberPath(path)) {
    return path as Route
  }

  if (isMessagePath(path)) {
    return path as Route
  }

  if (path === '/') {
    return '/'
  }

  if (path === '/friends') {
    return '/friends'
  }

  if (path === '/search') {
    return '/search'
  }

  if (path === '/settings') {
    return '/settings'
  }

  if (path === '/login') {
    return '/login'
  }

  if (path === '/register') {
    return '/register'
  }

  if (path === '/privacy' || path === '/terms') {
    return path
  }

  return '/'
}

export const links: NavigationLink[] = [
  {
    to: '/',
    label: 'Home',
    icon: homeIcon,
  },
  {
    to: '/search',
    label: 'Search',
    icon: searchIcon,
  },
  {
    to: '/friends',
    label: 'Friends',
    icon: friendsIcon,
  },
  {
    to: '/settings',
    label: 'Settings',
    icon: settingsIcon,
  },
]
