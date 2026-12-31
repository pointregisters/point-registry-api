import { NotFoundException } from '@nestjs/common'
import * as fs from 'fs'

import { MovementsService } from './movements.service'

jest.mock('fs', () => ({
	...jest.requireActual('fs'),
	existsSync: jest.fn(() => true),
	mkdirSync: jest.fn(),
	writeFileSync: jest.fn()
}))

describe('MovementsService - offline movements', () => {
	const image = { buffer: Buffer.from('photo') } as Express.Multer.File
	const execute = jest.fn()
	const callListeners = jest.fn()
	const queryBuilder: any = {
		insert: () => queryBuilder,
		values: () => queryBuilder,
		callListeners: (value: boolean) => {
			callListeners(value)
			return queryBuilder
		},
		execute
	}
	const repository = {
		findOneBy: jest.fn(),
		findOneByOrFail: jest.fn(),
		create: jest.fn((data) => data),
		createQueryBuilder: () => queryBuilder
	}
	const employees = {
		findByRegistrationAndCompany: jest.fn(),
		findByRegistrationAndPis: jest.fn()
	}
	const logger = new Proxy({}, { get: () => () => undefined })
	const service = new MovementsService(
		repository as any,
		{} as any,
		employees as any,
		logger as any
	)

	const send = (register = '2026-01-10 08:00:00', registration = '123') =>
		service.createMovementToRegistration(
			{ company: '1', region: 'America/Belem', register } as any,
			image,
			registration
		)

	beforeEach(() => {
		jest.clearAllMocks()
		execute.mockResolvedValue({})
		repository.findOneBy.mockResolvedValue(null)
		employees.findByRegistrationAndPis.mockResolvedValue(undefined)
		employees.findByRegistrationAndCompany.mockImplementation(
			async (registration) => ({ pis: `pis-${registration}`, company: 1 })
		)
	})

	it('generates the same uuid when the same movement is sent again', async () => {
		const first = await send()
		const second = await send()

		expect(first.uuid).toBe('621210ac-0e7d-56ac-ab60-15be72a1b1ab')
		expect(second.uuid).toBe(first.uuid)
		expect(callListeners).toHaveBeenCalledWith(false)
	})

	it('generates another uuid for another time or employee', async () => {
		const movements = [
			await send(),
			await send('2026-01-10 08:00:01'),
			await send('2026-01-10 08:00:00', '456')
		]

		expect(new Set(movements.map(({ uuid }) => uuid)).size).toBe(3)
	})

	it('saves a separate photo for movements received in the same minute', async () => {
		jest.useFakeTimers({ now: new Date('2026-01-10T12:00:00Z') })

		try {
			const first = await send('2026-01-10 08:00:00')
			const second = await send('2026-01-10 12:00:00')

			expect(first.image).toBe(
				`assets/photos_taken/pis-123-2026-01-100900-${first.uuid}.png`
			)
			expect(second.image).not.toBe(first.image)

			const savedPaths = (fs.writeFileSync as jest.Mock).mock.calls.map(
				([path]) => path
			)
			expect(savedPaths).toEqual([first.image, second.image])
		} finally {
			jest.useRealTimers()
		}
	})

	it('returns the stored movement without saving the photo again', async () => {
		const stored = { uuid: 'stored' }
		repository.findOneBy.mockResolvedValue(stored)

		await expect(send()).resolves.toBe(stored)
		expect(fs.writeFileSync).not.toHaveBeenCalled()
		expect(execute).not.toHaveBeenCalled()
	})

	it('returns the stored movement when another request inserts it first', async () => {
		const stored = { uuid: 'stored' }
		execute.mockRejectedValue({ code: 'ER_DUP_ENTRY' })
		repository.findOneByOrFail.mockResolvedValue(stored)

		await expect(send()).resolves.toBe(stored)
	})

	it('propagates other database errors', async () => {
		const error = { code: 'ER_LOCK_DEADLOCK' }
		execute.mockRejectedValue(error)

		await expect(send()).rejects.toBe(error)
	})

	it.each([
		['the branch of the tablet', '92', '92', '92'],
		['no company', 'undefined', 'undefined', 90]
	])(
		'uses the company of the employee when the app sends %s',
		async (_, company, companieRegister, expectedRegister) => {
			employees.findByRegistrationAndCompany.mockResolvedValue(undefined)
			employees.findByRegistrationAndPis.mockResolvedValue({
				pis: 'pis-123',
				company: 90
			})

			const movement = await service.createMovementToRegistration(
				{
					company,
					companieRegister,
					employeePis: 'pis-123',
					region: 'America/Belem',
					register: '2026-01-10 08:00:00'
				} as any,
				image,
				'123'
			)

			expect(employees.findByRegistrationAndPis).toHaveBeenCalledWith(
				'123',
				'pis-123'
			)
			expect(movement).toMatchObject({
				employeePis: 'pis-123',
				company: 90,
				companieRegister: expectedRegister
			})
		}
	)

	it('does not save anything for an unknown registration', async () => {
		employees.findByRegistrationAndCompany.mockResolvedValue(undefined)

		await expect(send()).rejects.toBeInstanceOf(NotFoundException)
		expect(fs.writeFileSync).not.toHaveBeenCalled()
		expect(execute).not.toHaveBeenCalled()
	})
})
