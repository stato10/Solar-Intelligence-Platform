import { PageOf, PageWindow } from "../../common/pagination";
import { CreateUserDto } from "../dto/create-user.dto";
import { UpdateUserDto } from "../dto/update-user.dto";
import { UserEntity } from "../entities/user.entity";

export const USERS_REPOSITORY = Symbol("USERS_REPOSITORY");

export interface UsersListFilter {
  role?: UserEntity["role"];
  /** Case-insensitive match on full name or email. */
  search?: string;
}

export interface UsersRepository {
  findPage(filter: UsersListFilter, window: PageWindow): Promise<PageOf<UserEntity>>;
  findById(id: string): Promise<UserEntity | null>;
  create(payload: CreateUserDto): Promise<UserEntity>;
  update(id: string, payload: UpdateUserDto): Promise<UserEntity>;
}
