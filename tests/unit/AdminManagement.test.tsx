import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { AdminManagement } from '../../src/app/admin/AdminManagement'

type Row = Record<string, unknown>
type Database = Record<string, Row[]>
type Filter = { column: string; value: unknown; values?: unknown[] }

const estateId = 'estate-test'
const houseId = 'house-test'

function createSupabaseMock(seed: Database = {}) {
  const database: Database = {
    houses: [],
    profiles: [],
    household_memberships: [],
    guards: [],
    vehicles: [],
    ...seed,
  }
  let nextId = 1

  const supabase = {
    from(table: string) {
      let operation: 'select' | 'insert' | 'update' = 'select'
      let payload: Row = {}
      let filters: Filter[] = []
      let orderColumn: string | null = null
      const builder: Record<string, (...args: never[]) => unknown> = {}

      const execute = async (): Promise<{ data: Row[] | Row | null; error: null }> => {
        const rows = database[table] ?? (database[table] = [])
        const matches = (row: Row) => filters.every(({ column, value, values }) =>
          values ? values.includes(row[column]) : row[column] === value,
        )

        if (operation === 'insert') {
          const inserted = { ...payload, id: payload.id ?? `${table}-${nextId++}` }
          rows.push(inserted)
          return { data: inserted, error: null }
        }

        if (operation === 'update') {
          rows.filter(matches).forEach((row) => Object.assign(row, payload))
          return { data: null, error: null }
        }

        const result = rows.filter(matches)
        if (orderColumn) {
          result.sort((left, right) => String(left[orderColumn] ?? '').localeCompare(String(right[orderColumn] ?? '')))
        }
        return { data: result, error: null }
      }

      builder.select = () => builder
      builder.eq = (column, value) => {
        filters.push({ column: String(column), value })
        return builder
      }
      builder.in = (column, values) => {
        filters.push({ column: String(column), value: undefined, values: values as unknown[] })
        return builder
      }
      builder.order = (column) => {
        orderColumn = String(column)
        return builder
      }
      builder.insert = (value) => {
        operation = 'insert'
        payload = value as Row
        return builder
      }
      builder.update = (value) => {
        operation = 'update'
        payload = value as Row
        return builder
      }
      builder.single = async () => {
        const result = await execute()
        return { data: result.data, error: null }
      }
      builder.then = (resolve, reject) => execute().then(resolve, reject)
      return builder
    },
  }

  return {
    client: supabase as unknown as SupabaseClient,
    database,
  }
}

async function renderAdmin(section: 'residents' | 'guards' | 'houses' | 'vehicles', seed: Database = {}) {
  const { client, database } = createSupabaseMock(seed)
  render(<AdminManagement supabase={client} estateId={estateId} initialSection={section} />)
  await waitFor(() => {
    expect(screen.getByRole('button', { name: `Add ${section === 'residents' ? 'resident' : section === 'vehicles' ? 'vehicle' : section === 'houses' ? 'house' : 'guard'}` }).hasAttribute('disabled')).toBe(false)
  })
  return database
}

afterEach(() => {
  cleanup()
})

describe('estate admin management', () => {
  it('creates a house and reads it back into the directory', async () => {
    const database = await renderAdmin('houses')

    fireEvent.change(screen.getByLabelText('House number'), { target: { value: 'House Test 901' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add house' }))

    expect(await screen.findByText('House added.')).toBeTruthy()
    expect(await screen.findByText('House Test 901')).toBeTruthy()
    expect(database.houses).toContainEqual(expect.objectContaining({
      estate_id: estateId,
      house_number: 'House Test 901',
    }))
  })

  it('creates a resident and household membership, then reads the resident back', async () => {
    const database = await renderAdmin('residents', {
      houses: [{ id: houseId, estate_id: estateId, house_number: 'House Test 901', status: 'active' }],
    })

    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Test Resident' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'resident-test@example.invalid' } })
    fireEvent.change(screen.getByLabelText('House'), { target: { value: houseId } })
    fireEvent.click(screen.getByRole('button', { name: 'Add resident' }))

    expect(await screen.findByText(/Resident added\./)).toBeTruthy()
    expect(await screen.findByText('Test Resident')).toBeTruthy()
    expect(database.profiles).toContainEqual(expect.objectContaining({
      estate_id: estateId,
      role: 'resident',
      full_name: 'Test Resident',
      email: 'resident-test@example.invalid',
    }))
    expect(database.household_memberships).toContainEqual(expect.objectContaining({
      house_id: houseId,
      relationship: 'Resident',
      is_primary_contact: false,
      status: 'active',
    }))
  })

  it('creates a guard and reads the guard profile back', async () => {
    const database = await renderAdmin('guards')

    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Test Guard' } })
    fireEvent.change(screen.getByLabelText('Employee reference'), { target: { value: 'TEST-GUARD-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add guard' }))

    expect(await screen.findByText(/Guard added\./)).toBeTruthy()
    expect(await screen.findByText('Test Guard')).toBeTruthy()
    expect(database.profiles).toContainEqual(expect.objectContaining({
      estate_id: estateId,
      role: 'security_guard',
      full_name: 'Test Guard',
    }))
    expect(database.guards).toContainEqual(expect.objectContaining({
      estate_id: estateId,
      employee_reference: 'TEST-GUARD-01',
      status: 'active',
    }))
  })

  it('creates a vehicle, reads it back, and persists a status change', async () => {
    const database = await renderAdmin('vehicles', {
      houses: [{ id: houseId, estate_id: estateId, house_number: 'House Test 901', status: 'active' }],
    })

    fireEvent.change(screen.getByLabelText('Destination house'), { target: { value: houseId } })
    fireEvent.change(screen.getByLabelText('Registration number'), { target: { value: 'gt-test-901' } })
    fireEvent.change(screen.getByLabelText('Make'), { target: { value: 'Toyota' } })
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'Corolla' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add vehicle' }))

    expect(await screen.findByText('Vehicle added.')).toBeTruthy()
    expect(await screen.findByText('GT-TEST-901')).toBeTruthy()
    const vehicle = database.vehicles[0]
    expect(vehicle).toEqual(expect.objectContaining({
      estate_id: estateId,
      house_id: houseId,
      registration_number: 'GT-TEST-901',
      make: 'Toyota',
      model: 'Corolla',
      status: 'active',
    }))

    fireEvent.change(screen.getByLabelText('Change status for GT-TEST-901'), { target: { value: 'suspended' } })
    await waitFor(() => expect(database.vehicles[0].status).toBe('suspended'))
    expect(await screen.findByText('suspended')).toBeTruthy()
  })
})
