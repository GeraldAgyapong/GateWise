import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { GateDashboard } from '../../src/app/gate/GateDashboard'

type Row = Record<string, unknown>
type Database = Record<string, Row[]>
type Filter = { column: string; operator: 'eq' | 'in' | 'gt' | 'gte' | 'lt'; value: unknown }

function createSupabaseMock(seed: Database = {}) {
  const database: Database = {
    estates: [{ id: 'estate-1', timezone: 'Africa/Accra' }],
    gates: [{ id: 'gate-1', estate_id: 'estate-1', name: 'Main Gate', status: 'active' }],
    access_sessions: [],
    visitor_requests: [],
    houses: [],
    vehicles: [],
    ...seed,
  }

  const supabase = {
    from(table: string) {
      let filters: Filter[] = []
      let orderColumn: string | null = null
      let ascending = true
      let rowLimit: number | null = null
      let headOnly = false
      const builder: Record<string, (...args: never[]) => unknown> = {}

      const execute = async () => {
        let rows = (database[table] ?? []).filter((row) => filters.every(({ column, operator, value }) => {
          if (operator === 'in') return (value as unknown[]).includes(row[column])
          if (operator === 'gt') return String(row[column] ?? '') > String(value)
          if (operator === 'gte') return String(row[column] ?? '') >= String(value)
          if (operator === 'lt') return String(row[column] ?? '') < String(value)
          return row[column] === value
        }))
        if (orderColumn) {
          rows = [...rows].sort((left, right) => {
            const comparison = String(left[orderColumn!] ?? '').localeCompare(String(right[orderColumn!] ?? ''))
            return ascending ? comparison : -comparison
          })
        }
        if (rowLimit !== null) rows = rows.slice(0, rowLimit)
        return { data: headOnly ? null : rows, count: rows.length, error: null }
      }

      builder.select = (_columns, options) => {
        headOnly = Boolean(options?.head)
        return builder
      }
      builder.eq = (column, value) => {
        filters.push({ column: String(column), operator: 'eq', value })
        return builder
      }
      builder.in = (column, value) => {
        filters.push({ column: String(column), operator: 'in', value })
        return builder
      }
      builder.gt = (column, value) => {
        filters.push({ column: String(column), operator: 'gt', value })
        return builder
      }
      builder.gte = (column, value) => {
        filters.push({ column: String(column), operator: 'gte', value })
        return builder
      }
      builder.lt = (column, value) => {
        filters.push({ column: String(column), operator: 'lt', value })
        return builder
      }
      builder.order = (column, options) => {
        orderColumn = String(column)
        ascending = options?.ascending !== false
        return builder
      }
      builder.limit = (value) => {
        rowLimit = Number(value)
        return builder
      }
      builder.maybeSingle = async () => {
        const result = await execute()
        return { ...result, data: Array.isArray(result.data) ? result.data[0] ?? null : result.data }
      }
      builder.single = builder.maybeSingle
      builder.then = (resolve, reject) => execute().then(resolve, reject)
      return builder
    },
    async rpc() {
      return { data: null, error: null }
    },
  }

  return supabase as unknown as SupabaseClient
}

async function renderDashboard(seed: Database = {}) {
  render(
    <GateDashboard
      supabase={createSupabaseMock(seed)}
      estateId="estate-1"
      role="estate_admin"
      userName="Test Admin"
      view="dashboard"
    />,
  )
  await waitFor(() => expect(screen.getByRole('button', { name: /Search/ }).hasAttribute('disabled')).toBe(false))
}

async function searchRegistration(registrationNumber: string) {
  fireEvent.change(screen.getByLabelText('Vehicle registration number'), { target: { value: registrationNumber } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
}

afterEach(cleanup)

describe('gate vehicle access status', () => {
  it('marks an active resident vehicle as allowed', async () => {
    await renderDashboard({
      vehicles: [{
        id: 'vehicle-1',
        estate_id: 'estate-1',
        house_id: 'house-1',
        registration_number: 'GW-100',
        normalized_registration_number: 'GW100',
        status: 'active',
      }],
      houses: [{ id: 'house-1', estate_id: 'estate-1', house_number: 'A1', status: 'active' }],
    })

    await searchRegistration('GW-100')

    expect(await screen.findByText('Resident vehicle · allowed to enter')).toBeTruthy()
    expect(screen.getByText('Resident vehicle · allowed to enter').className).toContain('badge-success')
  })

  it('marks an unknown vehicle as not allowed', async () => {
    await renderDashboard()

    await searchRegistration('GW-999')

    expect(await screen.findByText('Not allowed · no active resident vehicle or approved visitor pass found')).toBeTruthy()
    expect(screen.getByText('Not allowed · no active resident vehicle or approved visitor pass found').className).toContain('badge-danger')
    expect(screen.queryByRole('button', { name: 'Record entry' })).toBeNull()
  })

  it('allows a vehicle with an unexpired approved visitor request', async () => {
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    await renderDashboard({
      visitor_requests: [{
        id: 'visitor-request-1',
        estate_id: 'estate-1',
        house_id: 'house-1',
        visitor_name: 'Approved Visitor',
        vehicle_registration: 'GW-200',
        normalized_vehicle_registration: 'GW200',
        vehicle_make: 'Toyota',
        vehicle_colour: 'Blue',
        status: 'approved',
        expires_at: expiresAt,
        created_at: new Date().toISOString(),
      }],
      houses: [{ id: 'house-1', estate_id: 'estate-1', house_number: 'A1', status: 'active' }],
    })

    await searchRegistration('GW 200')

    expect(await screen.findByText('Approved visitor · allowed to enter')).toBeTruthy()
    expect(screen.getByText('Approved visitor · allowed to enter').className).toContain('badge-success')
  })

  it('does not allow a vehicle with an expired visitor approval', async () => {
    await renderDashboard({
      visitor_requests: [{
        id: 'expired-visitor-request',
        estate_id: 'estate-1',
        house_id: 'house-1',
        visitor_name: 'Expired Visitor',
        vehicle_registration: 'GW-300',
        normalized_vehicle_registration: 'GW300',
        status: 'approved',
        expires_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        created_at: new Date().toISOString(),
      }],
    })

    await searchRegistration('GW-300')

    expect(await screen.findByText('Not allowed · no active resident vehicle or approved visitor pass found')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Record entry' })).toBeNull()
  })
})
