import { createContext, useContext } from 'react'

export const PassengerContext = createContext(null)

export function usePassenger() {
  return useContext(PassengerContext)
}
