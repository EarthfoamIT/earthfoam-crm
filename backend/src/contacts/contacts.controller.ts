import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, JwtAuthGuard } from '../auth/auth.guard';
import { CrmAuthUser } from '../common/visibility.util';
import { ContactsService } from './contacts.service';

@UseGuards(JwtAuthGuard)
@Controller('contacts')
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Get()
  list(@CurrentUser() user: CrmAuthUser, @Query() query: Record<string, string>) {
    return this.contacts.list(user, query);
  }

  @Post()
  create(@CurrentUser() user: CrmAuthUser, @Body() body: any) {
    return this.contacts.create(user, body);
  }

  @Patch(':id')
  update(@CurrentUser() user: CrmAuthUser, @Param('id') id: string, @Body() body: any) {
    return this.contacts.update(user, Number(id), body);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.contacts.softDelete(Number(id));
  }
}
