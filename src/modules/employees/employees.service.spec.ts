import * as bcrypt from 'bcrypt'
import { EmployeesService } from './employees.service'

jest.mock('bcrypt', () => ({ compareSync: jest.fn(), hashSync: jest.fn() }))

describe('EmployeesService.validate', () => {
	const employee = { id: 1, name: 'Test', phoneUuid: 'hash', company: {} }
	const query = {
		leftJoin: jest.fn().mockReturnThis(),
		getOne: jest.fn(async () => ({ description: 'America/Sao_Paulo' }))
	}
	const logger: any = new Proxy({}, { get: () => () => undefined })

	const validate = () => {
		// 1ª busca: aparelho não vinculado; 2ª: já vinculado.
		const employees = {
			findOne: jest
				.fn()
				.mockResolvedValueOnce(null)
				.mockResolvedValueOnce(employee)
		}
		const service = Object.create(EmployeesService.prototype)
		Object.assign(service, {
			employeeRepository: employees,
			regionRepository: { createQueryBuilder: () => query },
			logger
		})
		return service.validate('1', 'device')
	}

	it('returns only the status when the device does not match', async () => {
		;(bcrypt.compareSync as jest.Mock).mockReturnValue(false)
		expect(await validate()).toEqual({ status: 'EXISTS' })
	})

	it('still returns the employee when the device matches', async () => {
		;(bcrypt.compareSync as jest.Mock).mockReturnValue(true)
		expect(await validate()).toMatchObject({
			status: 'AUTHORIZED',
			id: 1,
			phoneUuid: 'hash'
		})
	})
})
