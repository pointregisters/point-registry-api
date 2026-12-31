import {
	ExecutionContext,
	Injectable,
	UnauthorizedException
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { Reflector } from '@nestjs/core'
// Password
import { AuthGuard } from '@nestjs/passport'
import { CustomLogger } from 'src/modules/common/logger/custom-logger.service'
// Decorators
import { IS_PUBLIC_KEY } from '../decorators/is-public.decorator'

/**
 * off: não valida token.
 * observe: valida e registra quem seria bloqueado, mas deixa passar.
 * enforce: responde 401 sem token válido.
 */
export const AUTH_GUARD_MODES = ['off', 'observe', 'enforce'] as const
export type AuthGuardMode = (typeof AUTH_GUARD_MODES)[number]

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
	private readonly mode: AuthGuardMode

	constructor(
		private readonly reflector: Reflector,
		private readonly logger: CustomLogger,
		configService: ConfigService
	) {
		super()
		this.mode = configService.get<AuthGuardMode>('AUTH_GUARD_MODE') ?? 'off'
	}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		if (this.mode === 'off') return true

		const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
			context.getHandler(),
			context.getClass()
		])

		if (isPublic) return true

		try {
			return (await super.canActivate(context)) as boolean
		} catch (error) {
			if (this.mode === 'observe') {
				this.logWouldBlock(context, error)
				return true
			}

			throw new UnauthorizedException()
		}
	}

	handleRequest(err: any, user: any, info: any) {
		if (err || !user) {
			throw err || new UnauthorizedException(info?.message)
		}

		return user
	}

	private logWouldBlock(context: ExecutionContext, error: any) {
		const request = context.switchToHttp().getRequest()

		// Usa o padrão da rota, e não a URL, que pode conter PIS ou matrícula.
		this.logger.security('AUTH_GUARD would block request', {
			method: request.method,
			route: request.route?.path,
			reason: error?.message,
			ip: request.headers['x-forwarded-for'] || request.ip,
			userAgent: request.headers['user-agent'] || ''
		})
	}
}
