import { INestApplication } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { APP_GUARD } from '@nestjs/core'
import { JwtModule, JwtService } from '@nestjs/jwt'
import { PassportModule } from '@nestjs/passport'
import { Test } from '@nestjs/testing'
import * as request from 'supertest'

process.env.JWT_SECRET_KEY = 'test-secret'

import { CustomLogger } from 'src/modules/common/logger/custom-logger.service'
import { EmployeesController } from 'src/modules/employees/employees.controller'
import { EmployeesService } from 'src/modules/employees/employees.service'
import { TabletsCompaniesController } from 'src/modules/tablets-companies/tablets-companies.controller'
import { TabletsCompaniesService } from 'src/modules/tablets-companies/tablets-companies.service'
import { AuthService } from '../auth.service'
import { JwtStrategy } from '../strategies/jwt.strategy'
import { JwtAuthGuard } from './jwt-auth.guard'

const HASH = 'device-hash'

describe('JwtAuthGuard', () => {
	let app: INestApplication
	let tokens: Record<string, string | null>
	const logger = { security: jest.fn() }
	const employees = {
		findAll: jest.fn(async () => []),
		validate: jest.fn(async () => ({ status: 'EXISTS' })),
		verify: jest.fn(async (hash: string) =>
			hash === HASH ? { id: 1, registration: '1' } : { ready: false }
		)
	}
	const tablets = {
		findTabletsCompanyByUuid: jest.fn(async (uuid: string) =>
			uuid === HASH ? { id: 1 } : undefined
		)
	}

	const start = async (mode?: string) => {
		const module = await Test.createTestingModule({
			imports: [
				PassportModule,
				JwtModule.register({
					secret: 'test-secret',
					signOptions: { expiresIn: '1d' }
				})
			],
			controllers: [EmployeesController, TabletsCompaniesController],
			providers: [
				AuthService,
				JwtStrategy,
				{ provide: APP_GUARD, useClass: JwtAuthGuard },
				{ provide: ConfigService, useValue: { get: () => mode } },
				{ provide: CustomLogger, useValue: logger },
				{ provide: EmployeesService, useValue: employees },
				{ provide: TabletsCompaniesService, useValue: tablets }
			]
		}).compile()

		app = module.createNestApplication()
		await app.init()

		const jwt = module.get(JwtService)
		tokens = {
			valid: jwt.sign({ sub: 1 }),
			expired: jwt.sign({ sub: 1 }, { expiresIn: -10 }),
			missing: null
		}
	}

	const send = (method: 'get' | 'post', url: string, token: string) => {
		const req = request(app.getHttpServer())[method](url)
		return tokens[token]
			? req.set('Authorization', `Bearer ${tokens[token]}`)
			: req
	}

	beforeEach(() => jest.clearAllMocks())
	afterEach(() => app.close())

	describe('enforce', () => {
		beforeEach(() => start('enforce'))

		it.each([
			['valid', 200],
			['expired', 401],
			['missing', 401]
		])('common route with %s token returns %i', async (token, status) => {
			await send('get', '/employees', token).expect(status)
		})

		it.each(['valid', 'expired', 'missing'])(
			'device hash renews a %s token, and the new token works',
			async (token) => {
				const employee = await send('post', '/employees/verify', token)
					.send({ phoneUuid: HASH })
					.expect(201)
				const tablet = await send(
					'get',
					`/tablets-companies/verify-tablet/${HASH}`,
					token
				).expect(200)

				for (const { body } of [employee, tablet]) {
					await request(app.getHttpServer())
						.get('/employees')
						.set('Authorization', `Bearer ${body.token}`)
						.expect(200)
				}
			}
		)

		it('does not issue a token for an unknown device', async () => {
			const employee = await send('post', '/employees/verify', 'missing').send({
				phoneUuid: 'wrong'
			})
			const tablet = await send(
				'get',
				'/tablets-companies/verify-tablet/wrong',
				'missing'
			)

			expect(employee.body.token).toBeUndefined()
			expect(tablet.body.token).toBeUndefined()
		})

		it.each([undefined, '', '  ', { a: 1 }])(
			'rejects invalid hash %p without a lookup',
			async (phoneUuid) => {
				const { body } = await send(
					'post',
					'/employees/verify',
					'missing'
				).send({ phoneUuid })

				expect(body).toEqual({ ready: false })
				expect(employees.verify).not.toHaveBeenCalled()
			}
		)

		it('does not issue a token when the CPF belongs to another device', async () => {
			const { body } = await send(
				'post',
				'/employees/validate',
				'missing'
			).send({ cpf: '1', phoneUuid: 'other' })

			expect(body).toEqual({ status: 'EXISTS' })
		})
	})

	it.each([
		['expired', 'jwt expired'],
		['missing', 'No auth token']
	])('observe lets a %s token through and logs it', async (token, reason) => {
		await start('observe')
		await send('get', '/employees', token).expect(200)

		expect(logger.security).toHaveBeenCalledTimes(1)
		expect(logger.security).toHaveBeenCalledWith(
			expect.any(String),
			expect.objectContaining({ method: 'GET', route: '/employees', reason })
		)
	})

	it('observe does not log a valid token', async () => {
		await start('observe')
		await send('get', '/employees', 'valid').expect(200)
		expect(logger.security).not.toHaveBeenCalled()
	})

	it.each(['off', undefined])('mode %p does not validate', async (mode) => {
		await start(mode)
		await send('get', '/employees', 'missing').expect(200)
		expect(logger.security).not.toHaveBeenCalled()
	})
})
