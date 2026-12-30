import { Body, Controller, Post, Req, UsePipes } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  chatSchema,
  executeActionSchema,
  type ChatBody,
  type ExecuteActionBody,
} from './ai-chat.schema';
import { Auth } from '../common/decorators/auth.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AiService } from './ai.service';
import type { AuthenticatedRequest } from '../common/types/authenticated-request';

// `ai.use` and not just a session: every call spends the restaurant's paid LLM
// key, so the right to spend it is granted explicitly per role rather than
// implied by "has a staff account".
@Auth('ai.use')
@Controller('v1/ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  // 30/min is generous for a human typing and far below what a script needs to
  // burn a meaningful LLM balance; the app-wide 300/min default is not.
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('chat')
  @UsePipes(new ZodValidationPipe(chatSchema))
  async chat(@Body() dto: ChatBody, @Req() req: AuthenticatedRequest) {
    const user = req.user;
    return this.aiService.processChat({
      user,
      messages: dto.messages,
      branchId: dto.branchId,
      model: dto.model,
    });
  }

  // Executing a proposed action is the expensive, state-changing half.
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('execute-action')
  @UsePipes(new ZodValidationPipe(executeActionSchema))
  async executeAction(
    @Body() dto: ExecuteActionBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = req.user;
    return this.aiService.executeAction({
      user,
      branchId: dto.branchId,
      actionPayload: dto.actionPayload,
    });
  }
}
